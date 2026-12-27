import { join, basename, dirname, extname, resolve, isAbsolute, relative, sep } from "node:path";
import { createReadStream, existsSync, readFileSync, appendFileSync, realpathSync, lstatSync, statSync } from "node:fs";
import { link, unlink, copyFile, mkdir, utimes, constants } from "node:fs/promises";
import type { Library, Row } from "./library";
import { createHash } from "node:crypto";
import { recycle } from "./recycle";

type Job = "move" | "bin";
export interface Entry {
	src: string;
	dest: string;
	hash: string;
	backup?: string;
}
interface Operation {
	id: string;
	job: Job;
	entries: Entry[];
	state: "doing" | "done" | "undoing" | "undone";
}

export function source(lib: Library, row: Row) {
	const path = resolve(lib.real, row.path);
	if (!inside(lib.real, path) || realpathSync(path) !== path || !lstatSync(path).isFile())
		throw Error("The file changed. Open the folder again.");
	return path;
}
function inside(root: string, path: string) {
	const rel = relative(root, path);
	return !!rel && !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}
async function digest(file: string) {
	const h = createHash("sha256");
	for await (const block of createReadStream(file)) h.update(block);
	return h.digest("hex");
}
function available(dir: string, name: string, used: Set<string>) {
	const ext = extname(name),
		stem = basename(name, ext);
	let full = join(dir, name);
	for (let i = 2; existsSync(full) || used.has(full.toLowerCase()); i++) full = join(dir, stem + " (" + i + ")" + ext);
	used.add(full.toLowerCase());
	return full;
}
async function exclusiveCopy(from: string, to: string) {
	await copyFile(from, to, constants.COPYFILE_EXCL);
	const stat = statSync(from);
	await utimes(to, stat.atime, stat.mtime);
}
async function transfer(from: string, to: string, hash: string) {
	if (!existsSync(from)) {
		if (existsSync(to) && (await digest(to)) === hash) return;
		throw Error("A file is missing. Check both folders.");
	}
	if (realpathSync(from) !== from || (await digest(from)) !== hash)
		throw Error("A file changed. Both versions were left in place.");
	if (existsSync(to)) throw Error("A file already has that name. Move it aside and try again.");
	await mkdir(dirname(to), { recursive: true });
	if (realpathSync(dirname(to)) !== dirname(to)) throw Error("The destination changed.");
	try {
		await link(from, to);
	} catch (e) {
		if (!["EXDEV", "EPERM", "ENOTSUP"].includes((e as NodeJS.ErrnoException).code!)) throw e;
		await exclusiveCopy(from, to);
		if ((await digest(to)) !== hash || (await digest(from)) !== hash)
			throw Error("The copy changed. Both files were kept.");
	}
	await unlink(from);
}

export class Files {
	history = new Map<string, Operation>();
	journal: string;
	busy = false;
	problem = "";
	constructor(private lib: Library) {
		this.journal = join(lib.dir, "moves.jsonl");
		if (existsSync(this.journal))
			for (const line of readFileSync(this.journal, "utf8").split("\n")) {
				if (!line) continue;
				try {
					const op = JSON.parse(line) as Operation;
					this.history.set(op.id, op);
				} catch {
					this.problem = "An incomplete file operation needs attention.";
				}
			}
	}
	private log(op: Operation) {
		appendFileSync(this.journal, JSON.stringify(op) + "\n", { flush: true });
		this.history.set(op.id, op);
	}
	async recover() {
		for (const op of this.history.values())
			if (op.state === "doing" || op.state === "undoing") {
				try {
					await this.apply(op, true);
				} catch {
					this.problem = "An interrupted operation could not finish. Check both folders.";
				}
			}
	}
	private async apply(op: Operation, recover = false) {
		const undo = op.state === "undoing";
		if (op.job === "bin") {
			const pending: Entry[] = [];
			for (const ent of op.entries) {
				const present = existsSync(ent.src);
				if (recover && present === undo && (!present || (await digest(ent.src)) === ent.hash)) continue;
				if (present === undo) throw Error("The original path changed. No files were overwritten.");
				if (!undo && (await digest(ent.src)) !== ent.hash) throw Error("A file changed. Nothing was sent.");
				pending.push(ent);
			}
			if (pending.length) await recycle(pending, undo, this.lib.dir, () => this.log(op));
		} else
			for (const ent of op.entries) {
				const [from, to] = undo ? [ent.dest, ent.src] : [ent.src, ent.dest];
				if (recover && existsSync(from) && existsSync(to)) {
					const a = statSync(from, { bigint: true }),
						b = statSync(to, { bigint: true });
					if (a.ino === b.ino && a.dev === b.dev && (await digest(to)) === ent.hash) {
						await unlink(from);
						continue;
					}
				}
				await transfer(from, to, ent.hash);
			}
		op.state = undo ? "undone" : "done";
		this.log(op);
	}
	async run(action: string, body: Record<string, any>) {
		if (this.busy) throw Error("Another file operation is running.");
		this.busy = true;
		try {
			if (action === "undo" || action === "redo") {
				const op = this.history.get(body.id),
					undo = action === "undo";
				if (!op || !(undo ? ["done", "undoing"] : ["undone", "doing"]).includes(op.state))
					throw Error("That operation is unavailable.");
				for (const ent of op.entries) {
					const path = undo ? ent.src : ent.dest;
					if (path && (op.job === "move" || undo) && existsSync(path))
						throw Error("A file already has that name. Move it aside and try again.");
					if (undo && op.job === "move" && (!existsSync(ent.dest) || (await digest(ent.dest)) !== ent.hash))
						throw Error("The moved file is missing or changed.");
				}
				op.state = undo ? "undoing" : "doing";
				this.log(op);
				await this.apply(op);
				return { done: op.entries.length };
			}
			if (!Array.isArray(body.ids) || !body.ids.length || new Set(body.ids).size !== body.ids.length)
				throw Error("Select files first.");
			const bin = action === "bin";
			let dir = "";
			if (!bin) {
				if (!body.to?.trim() || !isAbsolute(body.to)) throw Error("Enter an absolute folder path.");
				await mkdir(body.to, { recursive: true });
				dir = realpathSync(body.to);
			}
			const used = new Set<string>(),
				entries: Entry[] = [];
			for (const id of body.ids) {
				const row = this.lib.byId.get(id);
				if (!row?.fp) throw Error("Wait for the files to finish reading.");
				const src = source(this.lib, row),
					stat = statSync(src);
				if (stat.size !== row.size || Math.round(stat.mtimeMs) !== row.mtime)
					throw Error("A file changed. Try again after reading.");
				if (action === "move" && dirname(src) === dir) throw Error("Choose a different folder.");
				const dest = bin ? "" : available(dir, basename(src), used);
				entries.push({ src, dest, hash: action === "copy" ? "" : await digest(src) });
			}
			if (action === "copy") {
				let done = 0;
				try {
					for (const e of entries) {
						await exclusiveCopy(e.src, e.dest);
						done++;
					}
				} catch {
					throw Error(done + " of " + entries.length + " files copied. Check the destination.");
				}
				return { done };
			}
			const op: Operation = { job: bin ? "bin" : "move", entries, id: crypto.randomUUID(), state: "doing" };
			this.log(op);
			try {
				await this.apply(op);
			} catch {
				// Only offer undo for entries that actually left the source.
				const moved = entries.filter((e) => !existsSync(e.src) && (e.backup || e.dest));
				for (const e of entries)
					if (!moved.includes(e) && e.backup && existsSync(e.src) && existsSync(e.backup)) await unlink(e.backup);
				op.entries = moved;
				op.state = moved.length ? "done" : "undone";
				this.log(op);
				if (!moved.length) throw Error("No files moved. Check permissions and free space.");
				return { id: op.id, done: moved.length, partial: true };
			}
			return { id: op.id, done: entries.length };
		} finally {
			this.busy = false;
			if (!this.lib.closed) await this.lib.scan();
		}
	}
}
