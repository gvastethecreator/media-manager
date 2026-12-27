import { Files } from "./files";
import { MarkFile } from "./marks";
import { Database } from "bun:sqlite";
import { mkdirSync, realpathSync, watch } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { type Kind, KINDS, type Read, readFile } from "./reader";

export const args = Bun.argv.slice(2);
const flag = (name: string) => {
	const i = args.indexOf(name);
	return i < 0 ? undefined : args[i + 1];
};
export const PORT = Number(flag("--port") ?? 48400);
export const HOME = flag("--index") ?? join(process.env.LOCALAPPDATA ?? process.env.HOME ?? ".", "Media Manager");
const WORKERS = 4;
const BATCH = 48;

export interface Row {
	id: number;
	path: string;
	kind: Kind;
	size: number;
	mtime: number;
	w: number;
	h: number;
	dur: number | null;
	fp: string | null;
	prompt: string | null;
	model: string | null;
	seed: string | null;
	color: string | null;
	extra: string | null;
	err: string | null;
}

export class Library {
	files: Files;
	marks: MarkFile;
	closed = false;
	epoch = crypto.randomUUID();
	dir: string;
	db: Database;
	thumbs: Database;
	rows = new Map<string, Row>();
	byId = new Map<number, Row>();
	todo: Row[] = [];
	busy = false;
	stats = { scanMs: 0, readMs: 0, read: 0, added: 0, moved: 0, gone: 0 };
	/** Where the files really are: the folder may be a link. Links inside it are not followed. */
	readonly real: string;
	constructor(
		readonly root: string,
		home: string,
	) {
		this.real = realpathSync(root);
		const dir = (this.dir = join(home, `${basename(root) || "drive"}-${Bun.hash.xxHash64(this.real).toString(36)}`));
		mkdirSync(dir, { recursive: true });
		this.files = new Files(this);
		this.marks = new MarkFile(this.real, dir);
		this.db = new Database(join(dir, "index.sqlite"));
		this.db.run("pragma journal_mode=wal");
		this.db.run("pragma synchronous=normal");
		this.thumbs = new Database(join(dir, "thumbs.sqlite"));
		if (
			[this.db, this.thumbs].some(
				(db) => (db.query("pragma user_version").get() as { user_version: number }).user_version !== 1,
			)
		) {
			this.db.run("drop table if exists file");
			this.thumbs.run("drop table if exists thumb");
			for (const db of [this.db, this.thumbs]) db.run("pragma user_version=1");
		}
		this.db.run(
			"create table if not exists file(id integer primary key autoincrement, path text not null unique, kind text not null, size int not null, mtime int not null, w int, h int, dur real, fp text, prompt text, model text, seed text, color text, sig blob, chip blob, extra text, err text)",
		);
		this.thumbs.run("pragma journal_mode=wal");
		this.thumbs.run("pragma synchronous=off");
		this.thumbs.run("create table if not exists thumb(id integer primary key, webp blob not null)");
		for (const r of this.db
			.query("select id, path, kind, size, mtime, w, h, dur, fp, prompt, model, seed, color, extra, err from file")
			.all() as Row[])
			this.keep(r);
		this.todo = [...this.rows.values()].filter((r) => !r.fp);
	}
	keep(r: Row) {
		this.rows.set(r.path, r);
		this.byId.set(r.id, r);
	}
	private scanning = Promise.resolve();
	scan() {
		this.scanning = this.scanning
			.then(() => this.inspect())
			.catch(() => {
				send({ error: "This folder cannot be opened" });
			});
		return this.scanning;
	}
	private async inspect() {
		if (this.closed) return;
		const changed: number[] = [];
		const t = performance.now();
		const seen = new Set<string>();
		const fresh: Row[] = [];
		const entries = (await readdir(this.real, { recursive: true, withFileTypes: true })).filter(
			(e) =>
				e.isFile() &&
				e.name.toLowerCase() !== "media-manager.json" &&
				Object.hasOwn(KINDS, e.name.split(".").pop()!.toLowerCase()) &&
				KINDS[e.name.split(".").pop()!.toLowerCase()],
		);
		const add = this.db.query("insert into file(path, kind, size, mtime, w, h) values(?, ?, ?, ?, 1, 1) returning id");
		const found: { path: string; kind: Kind; size: number; mtime: number }[] = [];
		for (let i = 0; i < entries.length; i += 256)
			await Promise.all(
				entries.slice(i, i + 256).map(async (e) => {
					const full = join(e.parentPath, e.name);
					try {
						const s = await stat(full);
						found.push({
							path: relative(this.real, full).split(sep).join("/"),
							kind: KINDS[e.name.split(".").pop()!.toLowerCase()]!,
							size: s.size,
							mtime: Math.round(s.mtimeMs),
						});
					} catch {
						/* gone while looking */
					}
				}),
			);
		if (this.closed) return;
		this.db.transaction(() => {
			for (const f of found) {
				seen.add(f.path);
				const old = this.rows.get(f.path);
				if (old && old.size === f.size && old.mtime === f.mtime) continue;
				if (old) {
					changed.push(old.id);
					this.forget(old);
				}
				const id = (add.get(f.path, f.kind, f.size, f.mtime) as { id: number }).id;
				const row = {
					id,
					...f,
					w: 1,
					h: 1,
					dur: null,
					fp: null,
					prompt: null,
					model: null,
					seed: null,
					color: null,
					extra: null,
					err: null,
				} as Row;
				this.keep(row);
				fresh.push(row);
			}
		})();
		const gone = [...this.rows.values()].filter((r) => !seen.has(r.path));
		for (const g of gone) this.forget(g);
		this.stats.scanMs = performance.now() - t;
		this.stats.added = fresh.length;
		this.stats.gone = gone.length;
		if (gone.length || changed.length) send({ gone: [...changed, ...gone.map((g) => g.id)] });
		if (fresh.length && sockets.size) send({ found: fresh.map(wire) });
		const waiting = new Set(this.todo);
		for (const r of fresh) if (!waiting.has(r)) this.todo.push(r);
		void this.work();
	}
	forget(r: Row) {
		this.rows.delete(r.path);
		this.byId.delete(r.id);
		this.db.run("delete from file where id=?", [r.id]);
		this.thumbs.run("delete from thumb where id=?", [r.id]);
	}
	async work() {
		if (this.busy || this.closed) return;
		this.busy = true;
		const t = performance.now();
		const order = this.todo; // the same array: a scan that finds more while this runs just adds to it
		order.sort((a, b) => Number(a.kind !== "picture") - Number(b.kind !== "picture"));
		let out: { row: Row; r: Read }[] = [];
		const flush = () => {
			if (this.closed) return;
			const lot = out.filter(({ row }) => this.byId.has(row.id));
			out = [];
			this.db.transaction(() => {
				for (const { row, r } of lot)
					this.db.run(
						"update file set w=?, h=?, dur=?, fp=?, prompt=?, model=?, seed=?, color=?, sig=?, chip=?, extra=?, err=? where id=?",
						[
							r.w,
							r.h,
							r.dur ?? null,
							r.fp,
							r.prompt ?? null,
							r.model ?? null,
							r.seed ?? null,
							r.color ?? null,
							r.sig ?? null,
							r.chip ?? null,
							r.extra ?? null,
							r.err ?? null,
							row.id,
						],
					);
			})();
			this.thumbs.transaction(() => {
				for (const { row, r } of lot)
					if (r.thumb) this.thumbs.run("insert or replace into thumb values(?, ?)", [row.id, r.thumb]);
			})();
			// Pixels stay on disk: only what search and layout need lives in memory.
			for (const { row, r } of lot)
				Object.assign(row, {
					w: r.w,
					h: r.h,
					fp: r.fp,
					dur: r.dur ?? null,
					prompt: r.prompt ?? null,
					model: r.model ?? null,
					seed: r.seed ?? null,
					color: r.color ?? null,
					extra: r.extra ?? null,
					err: r.err ?? null,
				});
			if (this.stats.read % 480 === 0) Bun.gc(true);
			if (sockets.size)
				send({
					read: lot.map(({ row, r }) => [
						...wire(row),
						r.chip ? Buffer.from(r.chip).toString("base64") : 0,
						r.sig ? Buffer.from(r.sig).toString("base64") : 0,
					]),
					left: this.todo.length,
				});
		};
		await Promise.all(
			Array.from({ length: WORKERS }, async () => {
				for (let row = order.shift(); row; row = order.shift()) {
					if (this.closed) return;
					if (!this.byId.has(row.id)) continue;
					const r = await readFile(join(this.real, row.path), row.kind, row.size).catch(() => ({
						fp: "unavailable-" + row.id,
						w: 4,
						h: 3,
						err: "Cannot read this file",
					}));
					out.push({ row, r });
					this.stats.read++;
					if (out.length >= BATCH) flush();
				}
			}),
		);
		if (this.closed) return;
		if (out.length) flush();
		this.stats.readMs += performance.now() - t;
		this.busy = false;
		if (this.stats.read > 256) Bun.gc(true);
		send({ idle: true, stats: this.stats });
		console.log(
			`[media-manager] ${this.rows.size} files. Look around ${this.stats.scanMs.toFixed(0)} ms, read ${this.stats.read} in ${(this.stats.readMs / 1000).toFixed(1)} s. ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB`,
		);
	}
	close() {
		this.closed = true;
		this.db.close();
		this.thumbs.close();
	}
}

export const wire = (r: Row) => [
	r.id,
	r.path,
	r.kind,
	r.size,
	r.mtime,
	r.w,
	r.h,
	r.dur ?? 0,
	r.fp ?? "",
	r.prompt ?? "",
	r.model ?? "",
	r.seed ?? "",
	r.color ?? "",
	r.extra ?? "",
	r.err ?? "",
];
export const sockets = new Set<Bun.ServerWebSocket<unknown>>();
export const send = (m: unknown) => {
	if (!sockets.size) return;
	const s = JSON.stringify(m);
	for (const w of sockets) w.send(s);
};

export let lib: Library | undefined;
let watcher: ReturnType<typeof watch> | undefined;

export const open = async (folder: string) => {
	const root = resolve(folder);
	if (!(await stat(root)).isDirectory()) throw new Error("That is not a folder");
	if (lib?.files.busy) throw Error("Wait for the transfer to finish.");
	const next = new Library(root, HOME);
	let wait: Timer | undefined;
	try {
		await next.files.recover();
		const changes = watch(next.real, { recursive: true }, (_, name) => {
			if (name?.startsWith("media-manager.json")) return;
			clearTimeout(wait);
			wait = setTimeout(() => void next.scan(), 700);
		});
		changes.on("error", () => send({ error: "Cannot watch this folder for changes" }));
		watcher?.close();
		lib?.close();
		lib = next;
		watcher = changes;
		send({ opened: true });
		void next.scan();
	} catch (e) {
		next.close();
		throw e;
	}
};
