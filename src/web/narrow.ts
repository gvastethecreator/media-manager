// What stays on the table, how it is grouped, and which words would split it best.
import { FAMILIES, hueOf, type Item, lib } from "./data";
import type { Marks } from "./marks";

export interface Step {
	k:
		| "word"
		| "phrase"
		| "color"
		| "kind"
		| "dir"
		| "time"
		| "run"
		| "like"
		| "kept"
		| "out"
		| "open"
		| "copies"
		| "bad"
		| "set";
	v: string;
	label: string;
}
export type By = "folder" | "run" | "time" | "color" | "kind" | "set";
export interface Group {
	key: string;
	label: string;
	items: Item[];
	step?: Step;
}

export const monthLabel = (m: string) => {
	const [y, n] = m.split("-").map(Number);
	return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][n! - 1]} ${y}`;
};
export const KIND_LABEL: Record<string, string> = {
	picture: "Pictures",
	clip: "Clips",
	sound: "Sound",
	model: "Models",
	note: "Notes",
	data: "Data",
};

const near = (ref: Item, list: Item[]) => {
	const s = lib.sig;
	const a = ref.i * 48;
	const d = list
		.filter((x) => x.lab)
		.map((it) => {
			let n = 0;
			const b = it.i * 48;
			for (let k = 0; k < 48; k += 3) {
				const l = s[a + k]! - s[b + k]!;
				const p = s[a + k + 1]! - s[b + k + 1]!;
				const q = s[a + k + 2]! - s[b + k + 2]!;
				n += l * l * 0.6 + (p * p + q * q) * 1.6;
			}
			return [Math.sqrt(n / 16), it] as const;
		})
		.sort((x, y) => x[0] - y[0]);
	return d.filter(([n], i) => i < 12 || (n < 21 && i < 60)).map((x) => x[1]);
};
const copies = (list: Item[]) => {
	const n = new Map<string, number>();
	for (const it of list) if (it.fp) n.set(it.fp, (n.get(it.fp) ?? 0) + 1);
	return list.filter((it) => (n.get(it.fp) ?? 0) > 1 && it.size > 0);
};

export const apply = (steps: Step[], marks: Marks): Item[] => {
	const showsOut = steps.some((s) => s.k === "out");
	let list = showsOut ? lib.sorted : lib.sorted.filter((it) => !marks.isOut(it));
	for (const { k, v } of steps) {
		if (k === "word")
			for (const w of v.split(" ").filter(Boolean)) list = list.filter((it) => it.text.includes(` ${w}`));
		else if (k === "phrase") list = list.filter((it) => it.phrases.includes(v));
		else if (k === "color") list = list.filter((it) => it.lab && it.family === v);
		else if (k === "kind") list = list.filter((it) => it.kind === v);
		else if (k === "dir") list = list.filter((it) => it.dir === v || it.dir.startsWith(`${v}/`));
		else if (k === "time") {
			const [a, b] = v.split("|");
			list = list.filter((it) => {
				return it.month >= a! && it.month <= b!;
			});
		} else if (k === "run") list = list.filter((it) => it.run === v);
		else if (k === "like") {
			const ref = lib.byId.get(Number(v));
			if (ref) list = near(ref, list);
		} else if (k === "kept") list = list.filter((it) => marks.isKept(it));
		else if (k === "out") list = list.filter((it) => marks.isOut(it));
		else if (k === "open") list = list.filter((it) => !marks.isKept(it) && !marks.isOut(it));
		else if (k === "copies") list = copies(list);
		else if (k === "bad") list = list.filter((it) => it.err);
		else if (k === "set") list = list.filter((it) => marks.inSet(v, it));
	}
	return list;
};
let counted: { of: Item[]; n: number } | null = null;
export const countCopies = () => {
	if (counted?.of !== lib.sorted) {
		const c = copies(lib.sorted);
		counted = { of: lib.sorted, n: c.length - new Set(c.map((x) => x.fp)).size };
	}
	return counted.n;
};

/** From light to dark, so that a color reads as a wash and not as noise. */
const tidy = (list: Item[]) => {
	const L = new Map(
		list.map((it) => {
			let n = 0;
			for (let k = 0; k < 48; k += 3) n += lib.sig[it.i * 48 + k]!;
			return [it, Math.round(n / 16 / 20) * -10 + hueOf(it)] as const;
		}),
	);
	return list.sort((a, b) => L.get(a)! - L.get(b)!);
};
const byTime = (a: Item, b: Item) => a.mtime - b.mtime || a.i - b.i;
export const group = (list: Item[], by: By, steps: Step[], marks: Marks): Group[] => {
	if (steps.at(-1)?.k === "like") return [{ key: "like", label: "", items: list }];
	if (steps.some((s) => s.k === "copies"))
		return [...Map.groupBy(list, (it) => it.fp)]
			.map(([key, items]) => ({ key, label: items[0]!.name, items: items.sort(byTime) }))
			.sort((a, b) => b.items.length - a.items.length);
	const out: Group[] = [];
	if (by === "folder") {
		// Skip levels that do not separate anything.
		let at = "";
		for (;;) {
			const g = Map.groupBy(list, (it) => {
				const rest = at ? it.dir.slice(at.length + 1) : it.dir;
				return rest.split("/")[0]!;
			});
			if (g.size === 1 && !g.has("")) {
				at = at ? `${at}/${[...g.keys()][0]}` : [...g.keys()][0]!;
				continue;
			}
			for (const [name, items] of g) {
				const v = name ? (at ? `${at}/${name}` : name) : at;
				out.push({
					key: `d:${v}:${name}`,
					label: name || "Loose files",
					items: items.sort(byTime),
					step: name ? { k: "dir", v, label: name } : undefined,
				});
			}
			break;
		}
		out.sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
	} else if (by === "time") {
		const months = Map.groupBy(list, (it) => it.month);
		if (months.size > 1)
			for (const [m, items] of [...months].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
				out.push({
					key: m,
					label: monthLabel(m),
					items: items.sort(byTime),
					step: { k: "time", v: `${m}|${m}`, label: monthLabel(m) },
				});
		else
			for (const [d, items] of [...Map.groupBy(list, (it) => new Date(it.mtime).toDateString().slice(0, 10))].sort(
				(a, b) => a[1][0]!.mtime - b[1][0]!.mtime,
			))
				out.push({ key: d, label: d, items: items.sort(byTime) });
	} else if (by === "color") {
		const g = Map.groupBy(list, (it) => (it.lab ? it.family : "none"));
		for (const f of FAMILIES)
			if (g.has(f)) out.push({ key: f, label: f, items: tidy(g.get(f)!), step: { k: "color", v: f, label: f } });
		if (g.has("none")) out.push({ key: "none", label: "no color", items: g.get("none")! });
	} else if (by === "kind") {
		const g = Map.groupBy(list, (it) => it.kind);
		for (const k of Object.keys(KIND_LABEL))
			if (g.has(k as Item["kind"]))
				out.push({
					key: k,
					label: KIND_LABEL[k]!,
					items: g.get(k as Item["kind"])!.sort(byTime),
					step: { k: "kind", v: k, label: KIND_LABEL[k]! },
				});
	} else if (by === "set") {
		for (const name of marks.sets()) {
			const items = list.filter((it) => marks.inSet(name, it));
			if (items.length) out.push({ key: `s:${name}`, label: name, items, step: { k: "set", v: name, label: name } });
		}
		const rest = list.filter((it) => !marks.sets().some((n) => marks.inSet(n, it)));
		if (rest.length) out.push({ key: "rest", label: "Not in a set", items: rest.sort(byTime) });
	} else {
		const common = tally(list);
		const alone: Item[] = [];
		for (const [run, items] of Map.groupBy(list, (it) => it.run)) {
			if (items.length < 2) {
				alone.push(...items);
				continue;
			}
			const p = items[0]!.phrases;
			const label = items[0]!.prompt
				? [...p]
						.sort((a, b) => common.get(a)! - common.get(b)!)
						.slice(0, 2)
						.sort((a, b) => p.indexOf(a) - p.indexOf(b))
						.join(", ")
				: p.join(" ") || items[0]!.name;
			out.push({ key: run, label, items: items.sort(byTime), step: { k: "run", v: run, label } });
		}
		out.sort((a, b) => a.items[0]!.mtime - b.items[0]!.mtime);
		if (alone.length) out.push({ key: "alone", label: "On their own", items: alone.sort(byTime) });
	}
	return out;
};

/** Files of one run share the same list of phrases, so counting lists is enough. */
const weigh = (list: Item[]) => {
	const n = new Map<string[], number>();
	for (const it of list) n.set(it.phrases, (n.get(it.phrases) ?? 0) + 1);
	return n;
};
const tally = (list: Item[]) => {
	const n = new Map<string, number>();
	for (const [ps, w] of weigh(list)) for (const p of ps) n.set(p, (n.get(p) ?? 0) + w);
	return n;
};
/** The words that would cut what is on the table closest to half, without saying the same thing twice. */
export const splits = (list: Item[], max = 9): { v: string; n: number }[] => {
	const n = list.length;
	if (n < 4) return [];
	const weights = [...weigh(list)];
	const cand = [...tally(list)]
		.filter(([v, c]) => c > 1 && c < n * 0.97 && c >= n * 0.012 && v.length < 34)
		.sort((a, b) => Math.abs(a[1] - n * 0.42) - Math.abs(b[1] - n * 0.42))
		.slice(0, 46);
	const chosen: { v: string; n: number; has: Set<string[]> }[] = [];
	for (const [v, c] of cand) {
		const has = new Set(weights.filter(([ps]) => ps.includes(v)).map(([ps]) => ps));
		if (
			chosen.some((o) => {
				let both = 0;
				for (const [ps, w] of weights) if (has.has(ps) && o.has.has(ps)) both += w;
				return both / (c + o.n - both) > 0.72;
			})
		)
			continue;
		chosen.push({ v, n: c, has });
		if (chosen.length >= max) break;
	}
	return chosen.map(({ v, n: c }) => ({ v, n: c })).sort((a, b) => b.n - a.n);
};
export const months = (list: Item[]) => {
	const n = new Map<string, number>();
	for (const it of list) n.set(it.month, (n.get(it.month) ?? 0) + 1);
	return n;
};
