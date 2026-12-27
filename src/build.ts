import { bundle } from "./server/main";
import { extractBundledPackages, NOTICES_PATH } from "./notices";
import { join } from "node:path";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const root = join(import.meta.dir, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };

async function makeIco(pngPath: string, outPath: string) {
	const sizes = [16, 32, 48, 256];
	const frames: { size: number; bytes: Uint8Array }[] = [];
	const src = Bun.file(pngPath);
	for (const size of sizes) {
		const bytes: Uint8Array =
			size === 256
				? new Uint8Array(await src.arrayBuffer())
				: new Uint8Array(await new Bun.Image(src).resize(size, size, { fit: "fill" }).png().bytes());
		frames.push({ size, bytes });
	}
	const header = new Uint8Array(6 + frames.length * 16);
	const view = new DataView(header.buffer);
	view.setUint16(0, 0, true);
	view.setUint16(2, 1, true);
	view.setUint16(4, frames.length, true);
	let offset = header.length;
	for (const [i, frame] of frames.entries()) {
		const p = 6 + i * 16;
		header[p] = frame.size === 256 ? 0 : frame.size;
		header[p + 1] = frame.size === 256 ? 0 : frame.size;
		header[p + 2] = 0;
		header[p + 3] = 0;
		view.setUint16(p + 4, 1, true);
		view.setUint16(p + 6, 32, true);
		view.setUint32(p + 8, frame.bytes.length, true);
		view.setUint32(p + 12, offset, true);
		offset += frame.bytes.length;
	}
	await Bun.write(outPath, new Blob([header, ...frames.map((f) => f.bytes as Uint8Array<ArrayBuffer>)]));
}

const input = await bundle();
const notices = await input.get("/THIRD_PARTY_NOTICES.txt")!.text();
writeFileSync(NOTICES_PATH, notices, "utf8");

const dir = join(root, "dist");
mkdirSync(dir, { recursive: true });
const tmp = mkdtempSync(join(dir, "bundle-"));
try {
	const entry = join(tmp, "entry.ts");
	const assets: string[] = [],
		imports: string[] = [];
	for (const [name, file] of input) {
		const id = "asset" + assets.length;
		await Bun.write(join(tmp, name), file);
		imports.push("import " + id + " from '." + name + "' with { type: 'file' }");
		assets.push("['" + name + "',Bun.file(" + id + ",{type:" + JSON.stringify(file.type) + "})]");
	}
	await Bun.write(
		entry,
		"import { launch } from '../../src/server/routes'\n" +
			imports.join("\n") +
			"\nawait launch(new Map([" +
			assets.join(",") +
			"]))",
	);
	const isWin = process.platform === "win32";
	const filename = isWin ? "media-manager.exe" : "media-manager";
	const outfile = join(dir, filename);
	let windows:
		| {
				icon?: string;
				title?: string;
				publisher?: string;
				version?: string;
				description?: string;
				copyright?: string;
		  }
		| undefined;
	if (isWin) {
		const ico = join(tmp, "icon.ico");
		await makeIco(join(root, "tray/icon.png"), ico);
		windows = {
			icon: ico,
			title: "Media Manager",
			publisher: "GvasteTheCreator",
			version: `${pkg.version}.0`,
			description: "Local-first media table for browsing and selecting files",
			copyright: "Copyright (c) 2024-2026 GvasteTheCreator",
		};
	}
	const result = await Bun.build({
		entrypoints: [entry],
		metafile: true,
		compile: { execArgv: ["--smol"], outfile, windows },
		minify: true,
		target: "bun",
	});
	if (!result.success) throw new AggregateError(result.logs);
	const serverPkgs = extractBundledPackages(result.metafile);
	if (serverPkgs.length) throw new Error(`Review notices for bundled server dependencies: ${serverPkgs.join(", ")}`);
	console.log("Built " + filename);

	if (isWin) {
		const zipName = `media-manager-${pkg.version}-windows-${process.arch}.zip`;
		const zipPath = join(dir, zipName);
		await Bun.Archive.write(
			zipPath,
			{
				[filename]: Bun.file(outfile),
				LICENSE: Bun.file(join(root, "LICENSE")),
				"THIRD_PARTY_NOTICES.txt": Bun.file(NOTICES_PATH),
			},
			{ format: "zip", compress: "deflate", level: 6 },
		);
		const zip = Bun.file(zipPath);
		const sha = new Bun.CryptoHasher("sha256").update(await zip.bytes()).digest("hex");
		await Bun.write(zipPath + ".sha256", `${sha}  ${zipName}\n`);
		console.log(`Packaged ${zipName} (${zip.size} bytes) sha256=${sha}`);
	}
} finally {
	rmSync(tmp, { recursive: true });
}
