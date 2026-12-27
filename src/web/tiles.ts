// Files that are not pictures draw their own tile: a sound shows its shape, a note shows its words, a model shows itself.
import { fileUrl, type Item } from "./data";

const LONG = 184;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const wrap = (
	c: OffscreenCanvasRenderingContext2D,
	text: string,
	x: number,
	y: number,
	w: number,
	lh: number,
	max: number,
) => {
	let n = 0;
	for (const para of text.split("\n")) {
		let line = "";
		for (const word of para.split(" ")) {
			const t = line ? `${line} ${word}` : word;
			if (c.measureText(t).width > w && line) {
				c.fillText(line, x, y + n * lh);
				line = word;
				if (++n >= max) return n;
			} else line = t;
		}
		c.fillText(line, x, y + n * lh);
		if (++n >= max) return n;
	}
	return n;
};

/** Only pictures and clips carry pixels of their own. */
export const isDrawn = (it: Item) => !!it.err || !(it.kind === "picture" || it.kind === "clip");

export const drawTile = async (it: Item, scale = 1): Promise<OffscreenCanvas> => {
	const k = (LONG / Math.max(it.w, it.h)) * scale;
	const W = Math.max(8, Math.round(it.w * k));
	const H = Math.max(8, Math.round(it.h * k));
	const cv = new OffscreenCanvas(W, H);
	const c = cv.getContext("2d")!;
	c.scale(scale, scale);
	const w = W / scale;
	const h = H / scale;
	const font = (px: number, weight = 500, stretch = "") => {
		c.font = `${weight} ${stretch} ${px}px Archivo, sans-serif`;
	};
	c.textBaseline = "alphabetic";
	if (it.err) {
		c.fillStyle = "#1a1a1a";
		c.fillRect(0, 0, w, h);
		c.strokeStyle = "#5a5a5a";
		c.setLineDash([4, 4]);
		c.strokeRect(5.5, 5.5, w - 11, h - 11);
		c.fillStyle = "#f0f0f0";
		font(17, 650);
		const n = wrap(c, it.err, 15, 34, w - 28, 20, 3);
		c.fillStyle = "#a3a3a3";
		font(12);
		wrap(c, it.name, 15, 42 + n * 20, w - 28, 15, 3);
		return cv;
	}
	if (it.kind === "sound") {
		c.fillStyle = "#262626";
		c.fillRect(0, 0, w, h);
		const p = it.extra.split(" ").map(Number);
		const bw = (w - 20) / p.length;
		c.fillStyle = "#ececec";
		p.forEach((v, i) => {
			const bh = Math.max(1.5, (v / 99) * (h - 56) * 1.5);
			c.fillRect(10 + i * bw, (h - 22) / 2 - bh / 2 + 6, Math.max(1, bw - 0.9), Math.min(h - 40, bh));
		});
		c.fillStyle = "#c9c9c9";
		font(12.5, 550);
		c.fillText(it.name.replace(/\.\w+$/, ""), 10, h - 10, w - 52);
		c.textAlign = "right";
		c.fillText(clock(it.dur), w - 10, h - 10);
		return cv;
	}
	if (it.kind === "model" || it.name.toLowerCase().endsWith(".pdf")) {
		c.resetTransform();
		try {
			if (it.kind === "model") await (await import("./viewers/model")).preview(it, cv);
			else await (await import("./viewers/pdf")).preview(fileUrl(it), cv);
			return cv;
		} catch {
			c.fillStyle = "#222";
			c.fillRect(0, 0, w, h);
			c.fillStyle = "#ddd";
			font(13);
			wrap(c, it.name, 10, 12, w - 20, 17, 5);
			return cv;
		}
	}
	if (it.kind === "note") {
		c.fillStyle = "#d9d9d6";
		c.fillRect(0, 0, w, h);
		c.fillStyle = "#161616";
		const lines = it.extra
			.replace(/^#+ /gm, "")
			.replace(/^\| ?-.*$/gm, "")
			.replace(/ ?\| ?/g, "  ")
			.split("\n")
			.filter((l) => l.trim());
		font(17, 750);
		const n = wrap(c, lines[0] ?? it.name, 11, 26, w - 22, 18, 3);
		font(11, 450);
		c.fillStyle = "#3a3a3a";
		wrap(c, lines.slice(1).join("\n"), 11, 32 + n * 18, w - 22, 14.5, Math.floor((h - 44 - n * 18) / 14.5));
		return cv;
	}
	if (it.kind === "data") {
		c.fillStyle = "#1e1e1e";
		c.fillRect(0, 0, w, h);
		c.fillStyle = "#b9b9b9";
		c.font = "9.5px ui-monospace, Consolas, monospace";
		const t = it.extra;
		const per = Math.floor((w - 20) / 5.3);
		for (let i = 0; i * per < t.length && 20 + i * 12.5 < h - 24; i++)
			c.fillText(t.slice(i * per, (i + 1) * per), 10, 20 + i * 12.5);
		c.fillStyle = "#1e1e1e";
		c.fillRect(0, h - 26, w, 26);
		c.fillStyle = "#ececec";
		font(12.5, 600);
		c.fillText(it.name, 10, h - 10, w - 20);
		return cv;
	}
	return cv;
};
