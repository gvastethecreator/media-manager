import { serve } from "./routes";
import { bundle } from "./main";
import { NOTICES_PATH } from "../notices";
import { test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Library } from "./library";

test("a move survives restart and undo leaves an occupied source alone", async () => {
	const work = mkdtempSync(join(tmpdir(), "media-manager-"));
	const root = join(work, "sources");
	mkdirSync(root);
	const original = join(root, "note.txt");
	const to = join(work, "picked");
	let lib = new Library(root, join(work, "cache"));
	try {
		writeFileSync(original, "first");
		await lib.scan();
		while (lib.busy) await Bun.sleep(5);
		const ids = [lib.rows.get("note.txt")!.id];
		await lib.files.run("copy", { ids, to });
		await lib.files.run("copy", { ids, to });
		expect(readFileSync(join(to, "note (2).txt"), "utf8")).toBe("first");
		const { id } = await lib.files.run("move", { ids, to });
		lib.close();
		lib = new Library(root, join(work, "cache"));
		await lib.files.recover();
		writeFileSync(original, "second");
		await expect(lib.files.run("undo", { id })).rejects.toThrow("already has that name");
		expect(readFileSync(original, "utf8")).toBe("second");
		expect(readFileSync(join(to, "note (3).txt"), "utf8")).toBe("first");
		rmSync(original);
		await lib.files.run("undo", { id });
		expect(readFileSync(original, "utf8")).toBe("first");
	} finally {
		lib.close();
		rmSync(work, { recursive: true });
	}
});

test("after a cut, resume unread files and report each broken file", async () => {
	const work = mkdtempSync(join(tmpdir(), "media-manager-"));
	const root = join(work, "library"),
		cache = join(work, "cache");
	mkdirSync(root);
	const cases = [
		["empty.png", "", "Empty file"],
		["unfinished.json", '{"x":', "Not valid JSON"],
		["torn.glb", "glTF", "Damaged file"],
		["header.jpg", "\xff\xd8\xff", "Damaged file"],
		["wrong.jpg", "hello", "Not a picture, whatever its name says"],
		["bad.png", "not an image", "Not a picture, whatever its name says"],
	];
	let lib = new Library(root, cache);
	try {
		for (const [file, data] of cases) writeFileSync(join(root, file), data, "latin1");
		await lib.scan();
		while (lib.busy) await Bun.sleep(5);
		for (const [file, , err] of cases) expect(lib.rows.get(file)?.err).toBe(err);
		lib.db.run("update file set fp=null,err=null where path='unfinished.json'");
		lib.close();
		lib = new Library(root, cache);
		await lib.scan();
		while (lib.busy) await Bun.sleep(5);
		expect(lib.stats.read).toBe(1);
		expect(lib.rows.get("unfinished.json")?.err).toBe("Not valid JSON");
	} finally {
		lib.close();
		rmSync(work, { recursive: true });
	}
});

test("only this window can change the open folder", async () => {
	const server = serve(new Map(), 0);
	try {
		const response = await fetch(new URL("/open", server.url), {
			method: "POST",
			headers: { Origin: "https://example.org" },
		});
		expect(response.status).toBe(403);
	} finally {
		await server.stop(true);
	}
});

test("bundled third-party notices match the repository file and serve cleanly", async () => {
	const assets = await bundle();
	const served = await assets.get("/THIRD_PARTY_NOTICES.txt")?.text();
	if (!served) throw new Error("Missing bundled THIRD_PARTY_NOTICES.txt");
	expect(readFileSync(NOTICES_PATH, "utf8").replace(/\r\n?/g, "\n")).toBe(served);
	const server = serve(assets, 0);
	try {
		const response = await fetch(new URL("/THIRD_PARTY_NOTICES.txt", server.url));
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/plain");
		expect(await response.text()).toBe(served);
	} finally {
		await server.stop(true);
	}
});
