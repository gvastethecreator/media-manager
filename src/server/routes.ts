import { source } from "./files";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename, dirname, join, sep } from "node:path";
import { CHIP, look } from "./reader";
import { args, lib, open, PORT, send, sockets, wire } from "./library";
const drives = async () =>
	(
		await Promise.all("ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(async (d) => (existsSync(`${d}:/`) ? `${d}:/` : "")))
	).filter(Boolean);
const under = (id: string) => {
	const r = lib?.byId.get(Number(id));
	try {
		return r && lib ? { r, full: source(lib, r) } : undefined;
	} catch {
		return;
	}
};
const JSON_ = (v: unknown, status = 200) => Response.json(v, { status, headers: { "cache-control": "no-store" } });
const forever = { "cache-control": "max-age=31536000, immutable" };

export function serve(assets: Map<string, Blob>, port = PORT) {
	const server = Bun.serve({
		error() {
			return JSON_({ err: "Cannot open this file" }, 400);
		},
		hostname: "127.0.0.1",
		port,
		websocket: { open: (w) => void sockets.add(w), close: (w) => void sockets.delete(w), message: () => {} },
		async fetch(q, s) {
			const u = new URL(q.url);
			// Only this page, on this machine, may talk to the program.
			const origin = "http://127.0.0.1:" + s.port;
			const from = q.headers.get("origin");
			if (
				q.headers.get("host") !== new URL(origin).host ||
				(from && from !== origin) ||
				((q.method === "POST" || u.pathname === "/live") && from !== origin)
			)
				return JSON_({ err: "Wrong origin" }, 403);
			const [, a, b = ""] = u.pathname.split("/");
			const asset = assets.get(a ? u.pathname : "/index.html");
			if (asset) {
				const headers = new Headers({
					"content-security-policy":
						"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:" +
						s.port +
						"; media-src 'self' blob:; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
				});
				if (a?.endsWith(".js") && q.headers.get("accept-encoding")?.includes("gzip")) {
					headers.set("content-encoding", "gzip");
					headers.set("content-type", "text/javascript");
					return new Response(Bun.gzipSync(await asset.arrayBuffer()), { headers });
				}
				return new Response(asset, { headers });
			}
			if (a === "live") return s.upgrade(q) ? undefined : JSON_({}, 400);
			if (a === "marks" && lib && q.method === "GET")
				return JSON_({
					...lib.marks.read(),
					problem: lib.files.problem,
					history: [...lib.files.history.values()].filter((o) => o.state === "done").map((o) => o.id),
				});
			if (a === "catalog")
				return lib
					? JSON_({ epoch: lib.epoch, root: lib.root, files: [...lib.rows.values()].map(wire), left: lib.todo.length })
					: JSON_({ epoch: "", root: "", files: [], left: 0 });
			if (a === "chips" && lib) {
				// Every chip in catalog order, RGB565. Big libraries get 16 px chips: at that count each picture is a few pixels wide anyway.
				const place = new Map([...lib.rows.values()].map((r, i) => [r.id, i]));
				const n = place.size;
				const S = n > 20_000 ? 16 : CHIP;
				const step = CHIP / S;
				const out = new Uint16Array(n * S * S);
				const sig = new Uint8Array(n * 48);
				for (const r of lib.db.query("select id, chip, sig from file where chip is not null").iterate() as Iterable<{
					id: number;
					chip: Uint8Array;
					sig: Uint8Array;
				}>) {
					const i = place.get(r.id);
					if (i === undefined) continue;
					sig.set(r.sig, i * 48);
					for (let y = 0, o = i * S * S; y < S; y++)
						for (let x = 0; x < S; x++, o++) {
							const p = (y * step * CHIP + x * step) * 3;
							out[o] = ((r.chip[p]! >> 3) << 11) | ((r.chip[p + 1]! >> 2) << 5) | (r.chip[p + 2]! >> 3);
						}
				}
				return new Response(new Blob([new Uint32Array([S, n]), out, sig]), {
					headers: { "cache-control": "no-store" },
				});
			}
			if (a === "thumbs" && lib) {
				// Many small pictures in one answer: [id, length] pairs, then the bytes.
				const ids = (await q.text()).split(",").map(Number).slice(0, 400);
				const get = lib.thumbs.query("select webp from thumb where id=?");
				const got = ids
					.map((id) => [id, (get.get(id) as { webp: Uint8Array } | null)?.webp] as const)
					.filter((g) => g[1]);
				return new Response(
					new Blob([
						new Uint32Array([got.length, ...got.flatMap(([id, w]) => [id, w!.length])]),
						...got.map((g) => g[1]! as Uint8Array<ArrayBuffer>),
					]),
				);
			}
			if (a === "file" || a === "mid") {
				const f = under(b);
				if (!f || u.searchParams.get("v") !== lib?.epoch) return new Response("", { status: 404 });
				if (f.r.kind === "picture" && !f.r.err) {
					const mid = a === "mid" && Math.max(f.r.w, f.r.h) > 1200;
					if (mid || /\.(heic|tiff?)$/i.test(f.full)) {
						const image = new (Bun as any).Image(Bun.file(f.full), { maxPixels: 200_000_000 });
						if (mid) image.resize(1100, 1100, { fit: "inside" });
						return new Response(await image.webp({ quality: mid ? 82 : 94 }).buffer(), {
							headers: { ...forever, "content-type": "image/webp" },
						});
					}
				}
				return new Response(Bun.file(f.full), {
					headers: {
						...forever,
						"x-content-type-options": "nosniff",
						"content-security-policy": "sandbox; default-src 'none'",
					},
				});
			}
			if (a === "stats")
				return JSON_({
					...lib?.stats,
					files: lib?.rows.size ?? 0,
					left: lib?.todo.length ?? 0,
					busy: lib?.busy ?? false,
					rss: process.memoryUsage().rss,
				});
			if (a === "places") {
				const at = u.searchParams.get("at") ?? "";
				if (!at) {
					const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
					return JSON_({
						at: "",
						up: null,
						folders: [
							...["Pictures", "Videos", "Downloads", "Desktop"].map((n) => join(home, n)).filter((p) => existsSync(p)),
							...(await drives()),
						].map((p) => ({ path: p, name: basename(p) || p })),
					});
				}
				try {
					const list = (await readdir(at, { withFileTypes: true })).filter(
						(e) => e.isDirectory() && !/^[.$]|^System Volume/.test(e.name),
					);
					return JSON_({
						at,
						up: dirname(at) === at ? "" : dirname(at),
						folders: list.map((e) => ({ path: join(at, e.name), name: e.name })),
					});
				} catch {
					return JSON_({ at, up: dirname(at), folders: [], err: "This folder cannot be opened" });
				}
			}
			if (q.method !== "POST") return new Response("", { status: 404 });
			if (
				!q.headers.get("content-type")?.startsWith("application/json") ||
				q.headers.get("x-library") !== (lib?.epoch ?? "")
			)
				return JSON_({ err: "The folder changed" }, 409);
			const body = (await q.json()) as Record<string, any>;
			if (a === "open") {
				if (!body.folder?.trim()) return JSON_({ err: "That folder does not exist" }, 400);
				if (lib?.files.busy) return JSON_({ err: "Wait for the transfer to finish." }, 409);
				try {
					await open(body.folder);
					return JSON_({ ok: true });
				} catch (e) {
					return JSON_(
						{
							err:
								(e as NodeJS.ErrnoException).code === "ENOENT"
									? "That folder does not exist"
									: "This folder cannot be opened",
						},
						400,
					);
				}
			}
			if (a === "preview" && lib) {
				const context = lib,
					r = context.byId.get(body.id);
				if (!r || !["sound", "clip"].includes(r.kind) || !r.fp || r.dur) return JSON_({});
				const image = body.frame ? await look(Buffer.from(body.frame, "base64")) : null;
				if (context.closed || context.byId.get(r.id) !== r) return JSON_({});
				const dur = Number(body.duration) || 0,
					extra = String(body.peaks ?? "").slice(0, 512),
					err = body.failed ? "This browser can’t play it" : "";
				const w = Number(body.w) || r.w,
					h = Number(body.h) || r.h;
				context.db.run("update file set w=?,h=?,dur=?,extra=?,err=?,color=?,chip=?,sig=? where id=?", [
					w,
					h,
					dur,
					extra,
					err,
					image?.color ?? null,
					image?.chip ?? null,
					image?.sig ?? null,
					r.id,
				]);
				if (image) context.thumbs.run("insert or replace into thumb values(?,?)", [r.id, image.thumb]);
				Object.assign(r, { w, h, dur, extra, err, color: image?.color ?? null });
				send({
					read: [
						[
							...wire(r),
							image ? Buffer.from(image.chip).toString("base64") : 0,
							image ? Buffer.from(image.sig).toString("base64") : 0,
						],
					],
					left: context.todo.length,
				});
				return JSON_({});
			}
			if (a && ["copy", "move", "bin", "undo", "redo"].includes(a) && lib) {
				s.timeout(q, 0);
				try {
					return JSON_(await lib.files.run(a, body));
				} catch (e) {
					return JSON_(
						{
							err:
								e instanceof Error && !("code" in e)
									? e.message
									: "Could not complete the operation. Check the folders.",
						},
						409,
					);
				}
			}
			if (a === "marks" && lib) {
				try {
					return JSON_(lib.marks.write(body));
				} catch {
					return JSON_({ err: "Marks could not be saved. Reopen the folder before making changes." }, 409);
				}
			}
			if (a === "reveal") {
				const f = under(String(body.id));
				if (f)
					Bun.spawn(
						process.platform === "win32"
							? ["explorer.exe", "/select," + f.full.split("/").join(sep)]
							: process.platform === "darwin"
								? ["open", "-R", f.full]
								: ["xdg-open", dirname(f.full)],
					);
				return JSON_({ ok: true });
			}
			return new Response("", { status: 404 });
		},
	});
	console.log(`[media-manager] http://127.0.0.1:${server.port}`);
	return server;
}
export async function launch(assets: Map<string, Blob>) {
	const server = serve(assets);
	const start = args.find(
		(a, i) => !a.startsWith("--") && !(args[i - 1] ?? "").startsWith("--p") && !(args[i - 1] ?? "").startsWith("--i"),
	);
	if (start) await open(start);
	if (!args.includes("--no-open")) {
		const url = "http://127.0.0.1:" + server.port;
		Bun.spawn(
			process.platform === "win32"
				? ["cmd", "/c", "start", "", url]
				: [process.platform === "darwin" ? "open" : "xdg-open", url],
			{ windowsHide: true },
		);
	}
}
