// Everything on the table fits the table. Groups become blocks of area (an ordered treemap), pictures become rows inside them.
import type { Item } from "./data";
import type { Group } from "./narrow";

export interface Block {
	key: string;
	label: string;
	n: number;
	x: number;
	y: number;
	w: number;
	h: number;
	group: Group;
	labelHeight: number;
	row: number;
}
export interface Placed {
	blocks: Block[];
	/** x, y, w, h of each item, in the order of `items`. */ rect: Float32Array;
	items: Item[];
}

const aspect = (it: Item) => Math.min(3, Math.max(0.4, it.w / it.h || 1));
const gapFor = (r: number) => (r < 9 ? 0.5 : r < 26 ? 1 : r < 64 ? 2 : r < 150 ? 5 : 10);

/** Blocks in reading order, close to squares. Grows each strip while its shapes improve. */
const strips = (areas: number[], W: number, H: number) => {
	const out: { x: number; y: number; w: number; h: number }[] = [];
	const total = areas.reduce((a, b) => a + b, 0) || 1;
	const k = (W * H) / total;
	const rows: number[][] = [];
	let cur: number[] = [];
	const cost = (r: number[]) => {
		const s = r.reduce((a, b) => a + b, 0) * k;
		const h = s / W;
		return (
			r.reduce((m, a) => {
				const w = (a * k) / h;
				return m + Math.max(w / h / 1.35, (h * 1.35) / w);
			}, 0) / r.length
		);
	};
	for (const a of areas) {
		if (cur.length && cost([...cur, a]) > cost(cur)) {
			rows.push(cur);
			cur = [a];
		} else cur.push(a);
	}
	if (cur.length) {
		const prev = rows.at(-1);
		if (prev && cost([...prev, ...cur]) < cost(cur) * 1.05) prev.push(...cur);
		else rows.push(cur);
	}
	let y = 0;
	for (const r of rows) {
		const s = r.reduce((a, b) => a + b, 0) * k;
		const h = s / W;
		let x = 0;
		for (const a of r) {
			const w = (a * k) / h;
			out.push({ x, y, w, h });
			x += w;
		}
		y += h;
	}
	return out;
};

/** The tallest rows that still fit. Returns the height used and writes the rectangles when `rect` is given. */
const flow = (
	A: Float32Array,
	w: number,
	r: number,
	rect?: Float32Array,
	at = 0,
	ox = 0,
	oy = 0,
	h = 0,
	center = false,
) => {
	const g = gapFor(r);
	const n = A.length;
	let y = 0;
	let i = 0;
	const lines: [number, number, number, number][] = [];
	while (i < n) {
		let sum = 0;
		let j = i;
		while (j < n && (j === i || (sum + A[j]!) * r + g * (j - i) <= w + r * 0.35)) sum += A[j++]!;
		const free = w - g * (j - i - 1);
		const full = j < n || sum * r > free;
		const rh = Math.min(full ? free / sum : r, r * 1.35);
		lines.push([i, j, y, rh]);
		y += rh + g;
		i = j;
	}
	const used = y - g;
	if (rect) {
		const dy = center ? Math.max(0, (h - used) / 2) : 0;
		for (const [a, b, ly, rh] of lines) {
			let sum = 0;
			for (let k = a; k < b; k++) sum += A[k]!;
			let x = ox + (center ? Math.max(0, (w - sum * rh - g * (b - a - 1)) / 2) : 0);
			for (let k = a; k < b; k++) {
				const iw = A[k]! * rh;
				const o = (at + k) * 4;
				rect[o] = x;
				rect[o + 1] = oy + dy + ly;
				rect[o + 2] = iw;
				rect[o + 3] = rh;
				x += iw + g;
			}
		}
	}
	return used;
};

export const place = (groups: Group[], W: number, H: number, narrow: boolean): Placed => {
	const items = groups.flatMap((g) => g.items);
	const rect = new Float32Array(items.length * 4);
	const LABEL = groups.length > 90 ? 14 : 22;
	const alone = groups.length === 1;
	const sums = groups.map((g) => g.items.reduce((s, it) => s + aspect(it), 0));
	const cell = (W * H * 0.8) / (sums.reduce((a, b) => a + b, 0) || 1);
	// Small groups keep enough room for their name.
	const least = groups.length > 40 ? 0 : Math.min(narrow ? 4200 : 9500, (W * H) / groups.length / 3);
	const areas = sums.map((s, i) => {
		const a = s * cell;
		// A tiny set next to a full library still needs a clickable name.
		const minimum =
			groups[i].step?.k === "set" ? Math.min((narrow ? 108 : 144) * H, (W * H) / (groups.length * 2)) : least;
		return Math.max(minimum, a + LABEL * Math.sqrt(a) * 1.5 + 260);
	});
	const boxes = alone ? [{ x: 0, y: 0, w: W, h: H }] : strips(areas, W, H);
	let at = 0;
	const blocks = groups.map((g, i): Block => {
		const b = boxes[i]!;
		const pad = alone ? 0 : Math.min(narrow ? 5 : 9, b.w * 0.08);
		const labelled = (!alone || g.step?.k === "set") && b.w > 26 && b.h > 34;
		const top = labelled ? Math.max(14, Math.min(LABEL, b.h * 0.3)) : 0;
		const w = Math.max(2, b.w - pad);
		const h = Math.max(2, b.h - pad - top);
		const A = Float32Array.from(g.items, aspect);
		let lo = 0.5;
		let hi = h;
		if (g.items.length === 1) hi = Math.min(h, w / A[0]!);
		const top_ = hi;
		for (let k = g.items.length > 3000 ? 11 : 18; k > 0; k--) {
			const m = (lo + hi) / 2;
			if (flow(A, w, m) <= h) lo = m;
			else hi = m;
		}
		// Rows break at whole pictures, so a taller row can fit where a shorter one does not. Look a little higher.
		if (g.items.length < 1200)
			for (let m = Math.min(top_, lo * 1.7); m > lo; m -= lo * 0.012)
				if (flow(A, w, m) <= h) {
					lo = m;
					break;
				}
		flow(A, w, lo, rect, at, b.x, b.y + top, h, alone && g.items.length < 90);
		at += g.items.length;
		return { key: g.key, label: g.label, n: g.items.length, ...b, group: g, labelHeight: top, row: lo };
	});
	return { blocks, rect, items };
};
