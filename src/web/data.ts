// The catalog in memory. The whole library fits here: names, words, colors and a 32 px chip for every file.
export type Kind = "picture" | "clip" | "sound" | "model" | "note" | "data";
export interface Item {
	/** Slot in the chip texture and in every typed array. Never reused. */
	i: number;
	id: number;
	path: string;
	dir: string;
	name: string;
	kind: Kind;
	size: number;
	mtime: number;
	w: number;
	h: number;
	dur: number;
	fp: string;
	prompt: string;
	model: string;
	seed: string;
	lab: [number, number, number] | null;
	extra: string;
	err: string;
	phrases: string[];
	text: string;
	family: string;
	run: string;
	read: boolean;
	/** "2026-03" */
	month: string;
}
type Wire = [
	number,
	string,
	Kind,
	number,
	number,
	number,
	number,
	number,
	string,
	string,
	string,
	string,
	string,
	string,
	string,
	(string | 0)?,
	(string | 0)?,
];
export const lib = {
	epoch: "",
	next: 0,
	root: "",
	items: [] as Item[],
	/** The same files by date. Everything on the table starts from this order. */
	sorted: [] as Item[],
	byId: new Map<number, Item>(),
	sig: new Uint8Array(0),
	left: 0,
	chipSize: 32,
	/** Called with new pixels for a slot. */
	onChip: (_i: number, _rgb565: Uint16Array) => {},
	onError: (_message: string) => {},
	onChange: (_what: "found" | "read" | "gone" | "opened" | "idle", _n: number) => {},
};

// ---- colors people name ------------------------------------------------------------------------------------------

export const FAMILIES = [
	"red",
	"orange",
	"brown",
	"yellow",
	"green",
	"teal",
	"blue",
	"purple",
	"pink",
	"white",
	"gray",
	"black",
] as const;
const family = (lab: Item["lab"]) => {
	if (!lab) return "gray";
	const [l, a, b] = lab;
	const c = Math.hypot(a, b);
	const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
	if (c < 0.035) return l > 0.82 ? "white" : l < 0.32 ? "black" : "gray";
	if (h < 14 || h >= 340) return l > 0.62 ? "pink" : "red";
	if (h < 42) return l > 0.74 && c < 0.12 ? "pink" : l < 0.4 ? "brown" : "red";
	if (h < 74) return l < 0.52 ? "brown" : "orange";
	if (h < 112) return l < 0.52 ? "brown" : "yellow";
	if (h < 165) return "green";
	if (h < 222) return "teal";
	if (h < 285) return "blue";
	if (h < 325) return "purple";
	return l > 0.6 ? "pink" : "purple";
};
export const hueOf = (it: Item) => (it.lab ? (Math.atan2(it.lab[2], it.lab[1]) / 6.28319 + 1.04) % 1 : 2);
export const cssOf = (it: Item) => (it.lab ? `oklab(${it.lab[0]} ${it.lab[1]} ${it.lab[2]})` : "#444");

// ---- words -------------------------------------------------------------------------------------------------------

const plain = (s: string) =>
	s
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
const phraseCache = new Map<string, string[]>();
const phrasesOf = (prompt: string, name: string) => {
	const key =
		prompt ||
		name
			.replace(/\.\w+$/, "")
			.replace(/[\d_().[\]-]+/g, " ")
			.trim();
	let p = phraseCache.get(key);
	if (!p) {
		p = prompt
			? prompt
					.split(",")
					.map((s) => s.trim().toLowerCase())
					.filter(Boolean)
			: plain(key)
					.split(" ")
					.filter((w) => w.length > 2 && w !== "copy" && w !== "small");
		phraseCache.set(key, p);
	}
	return p;
};
const fill = (it: Item, f: Wire) => {
	[it.id, it.path, it.kind, it.size, it.mtime, it.w, it.h, it.dur, it.fp, it.prompt, it.model, it.seed] =
		f as unknown as [number, string, Kind, number, number, number, number, number, string, string, string, string];
	it.extra = f[13];
	it.err = f[14];
	it.read = !!it.fp;
	const cut = it.path.lastIndexOf("/");
	it.dir = cut < 0 ? "" : it.path.slice(0, cut);
	it.name = it.path.slice(cut + 1);
	it.lab = f[12] ? (f[12].split(" ").map(Number) as [number, number, number]) : null;
	const day = new Date(it.mtime);
	it.month = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}`;
	it.family = family(it.lab);
	it.phrases = phrasesOf(it.prompt, it.name);
	it.text = ` ${plain(`${it.path} ${it.prompt} ${it.model} ${it.kind === "note" ? it.extra : ""}`)}`;
	return it;
};
const make = (f: Wire): Item => {
	const it = fill({ i: lib.next++ } as Item, f);
	lib.items.push(it);
	lib.byId.set(it.id, it);
	return it;
};

/** A run is one prompt with one model, or files with the same name stem saved within half an hour of each other. */
export const findRuns = () => {
	const last = new Map<string, { t: number; k: number }>();
	lib.sorted = [...lib.items].sort((a, b) => a.mtime - b.mtime || a.i - b.i);
	for (const it of lib.sorted) {
		if (it.prompt) {
			it.run = `${it.prompt}|${it.model}`;
			continue;
		}
		const stem = `${it.dir}/${it.name.replace(/\d+/g, "").toLowerCase()}`;
		const l = last.get(stem);
		const k = l && it.mtime - l.t < 1_800_000 ? l.k : (l?.k ?? 0) + 1;
		last.set(stem, { t: it.mtime, k });
		it.run = `${stem}|${k}`;
	}
};

// ---- loading -----------------------------------------------------------------------------------------------------

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const to565 = (rgb: Uint8Array) => {
	const o = new Uint16Array(rgb.length / 3);
	for (let i = 0; i < o.length; i++)
		o[i] = ((rgb[i * 3]! >> 3) << 11) | ((rgb[i * 3 + 1]! >> 2) << 5) | (rgb[i * 3 + 2]! >> 3);
	return o;
};
const growSig = (n: number) => {
	if (lib.sig.length >= n * 48) return;
	const s = new Uint8Array(Math.ceil(n * 1.3 + 256) * 48);
	s.set(lib.sig);
	lib.sig = s;
};

const loadLive = async () => {
	const c = (await (await fetch("/catalog")).json()) as { epoch: string; root: string; files: Wire[]; left: number };
	lib.epoch = c.epoch;
	lib.next = 0;
	lib.sig = new Uint8Array(0);
	phraseCache.clear();
	for (const url of blobUrl.values()) URL.revokeObjectURL(url);
	blobUrl.clear();
	lib.root = c.root;
	lib.left = c.left;
	lib.items = [];
	lib.byId.clear();
	for (const f of c.files) make(f);
	growSig(lib.next);
	if (!c.files.length) return [];
	const buf = await (await fetch("/chips")).arrayBuffer();
	const [S, n] = new Uint32Array(buf, 0, 2) as unknown as [number, number];
	lib.chipSize = S;
	lib.sig.set(new Uint8Array(buf, 8 + n * S * S * 2, n * 48));
	return [new Uint16Array(buf, 8, n * S * S)];
};
export const connect = (ready: () => Promise<void>) => {
	const w = new WebSocket(`ws://${location.host}/live`);
	let loading: Promise<void> | null = null;
	w.onopen = () => {
		loading = ready().finally(() => {
			loading = null;
		});
	};
	w.onmessage = async (e) => {
		if (loading) await loading;
		const m = JSON.parse(e.data as string) as {
			error?: string;
			found?: Wire[];
			read?: Wire[];
			gone?: number[];
			opened?: boolean;
			idle?: boolean;
			left?: number;
		};
		if (m.error) return lib.onError(m.error);
		if (m.opened) {
			location.reload();
			return;
		}
		if (m.gone) {
			for (const id of m.gone) lib.byId.delete(id);
			lib.items = lib.items.filter((it) => lib.byId.has(it.id));
			lib.onChange("gone", m.gone.length);
		}
		if (m.found) {
			for (const f of m.found) {
				const old = lib.byId.get(f[0]);
				if (old) fill(old, f);
				else make(f);
			}
			growSig(lib.next);
			lib.left = lib.items.filter((x) => !x.read).length;
			lib.onChange("found", m.found.length);
		}
		if (m.read) {
			for (const f of m.read) {
				const it = lib.byId.get(f[0]);
				if (!it) continue;
				fill(it, f);
				if (f[16]) lib.sig.set(b64(f[16]), it.i * 48);
				if (f[15]) {
					const full = to565(b64(f[15]));
					if (lib.chipSize === 32) lib.onChip(it.i, full);
					else {
						const S = lib.chipSize,
							k = 32 / S;
						const o = new Uint16Array(S * S);
						for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) o[y * S + x] = full[y * k * 32 + x * k]!;
						lib.onChip(it.i, o);
					}
				}
			}
			lib.left = m.left ?? 0;
			lib.onChange("read", m.read.length);
		}
		if (m.idle) {
			lib.left = 0;
			lib.onChange("idle", 0);
		}
	};
	w.onclose = () => setTimeout(() => location.reload(), 1500);
};
export const load = loadLive;
export const fileUrl = (it: Item) => "/file/" + it.id + "?v=" + lib.epoch;
export const midUrl = (it: Item) => "/mid/" + it.id + "?v=" + lib.epoch;
const blobUrl = new Map<number, string>();
export const thumbBlobs = async (list: Item[], each: (it: Item, b: Blob) => void) => {
	for (let k = 0; k < list.length; k += 240) {
		const lot = list.slice(k, k + 240);
		const buf = await (await fetch("/thumbs", { method: "POST", body: lot.map((x) => x.id).join(",") })).arrayBuffer();
		const n = new Uint32Array(buf, 0, 1)[0]!;
		const head = new Uint32Array(buf, 4, n * 2);
		let at = 4 + n * 8;
		for (let j = 0; j < n; j++) {
			const len = head[j * 2 + 1]!;
			const it = lib.byId.get(head[j * 2]!);
			if (it) each(it, new Blob([new Uint8Array(buf, at, len)], { type: "image/webp" }));
			at += len;
		}
	}
};
export const thumbUrl = async (it: Item): Promise<string> => {
	const old = blobUrl.get(it.id);
	if (old) return old;
	let url = "";
	await thumbBlobs([it], (_, b) => {
		url = URL.createObjectURL(b);
	});
	if (blobUrl.size > 600) {
		const [k, v] = blobUrl.entries().next().value!;
		URL.revokeObjectURL(v);
		blobUrl.delete(k);
	}
	if (url) blobUrl.set(it.id, url);
	return url;
};

export async function post(path: string, body: object) {
	const response = await fetch(path, {
		method: "POST",
		headers: { "Content-Type": "application/json", "X-Library": lib.epoch },
		body: JSON.stringify(body),
	});
	const data = await response.json();
	if (!response.ok || data.err) throw new Error(data.err || "The folder changed. Open it again.");
	return data;
}
