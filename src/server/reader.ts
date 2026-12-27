import { runParsers } from "./prompts/engine-parsers/engine-parser-registry";
import { extractAIMetadataFromChunks, extractPngTextChunks } from "./prompts/png-parser.service";
import { extractC2PAData } from "./prompts/c2pa-parser.service";
// Reads one file and returns everything the wall needs to know about it. Never throws: a bad file comes back with `err`.
import { inflateSync } from "node:zlib";

const BunImage = (Bun as any).Image as new (input: unknown, options?: { maxPixels?: number }) => any;

export type Kind = "picture" | "clip" | "sound" | "model" | "note" | "data";
export const KINDS: Record<string, Kind> = {
	mp4: "clip",
	webm: "clip",
	avi: "clip",
	mov: "clip",
	mkv: "clip",
	flv: "clip",
	wmv: "clip",
	m4v: "clip",
	mpg: "clip",
	mpeg: "clip",
	"3gp": "clip",
	mp3: "sound",
	wav: "sound",
	flac: "sound",
	aac: "sound",
	ogg: "sound",
	wma: "sound",
	m4a: "sound",
	opus: "sound",
	aiff: "sound",
	glb: "model",
	gltf: "model",
	obj: "model",
	stl: "model",
	ply: "model",
	fbx: "model",
	dae: "model",
	"3ds": "model",
	blend: "model",
	x3d: "model",
	md: "note",
	txt: "note",
	pdf: "note",
	doc: "note",
	docx: "note",
	rtf: "note",
	odt: "note",
	pages: "note",
	epub: "note",
	mobi: "note",
	json: "data",
	svg: "picture",
	ico: "picture",
	jpg: "picture",
	jpeg: "picture",
	png: "picture",
	webp: "picture",
	gif: "picture",
	bmp: "picture",
	avif: "picture",
	heic: "picture",
	tif: "picture",
	tiff: "picture",
};
export const CHIP = 32;
export const THUMB = 184;

export interface Read {
	w: number;
	h: number;
	dur?: number;
	fp: string;
	prompt?: string;
	model?: string;
	seed?: string;
	color?: string;
	/** 4 x 4 grid of OKLab values, used for "like this". */
	sig?: Uint8Array;
	/** 32 x 32 RGB, stretched. */
	chip?: Uint8Array;
	thumb?: Uint8Array;
	/** Peaks, first words or whatever draws the tile of a file that is not a picture. */
	extra?: string;
	err?: string;
}

// ---- color -------------------------------------------------------------------------------------------------------

const lin = Float32Array.from({ length: 256 }, (_, i) =>
	i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4,
);
const oklab = (r: number, g: number, b: number): [number, number, number] => {
	const [R, G, B] = [lin[r]!, lin[g]!, lin[b]!];
	const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
	const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
	const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	];
};
/** The color a person would name: vivid pixels weigh more than gray ones, and the middle more than the border. */
const describe = (rgb: Uint8Array) => {
	const sig = new Uint8Array(48);
	const cell = new Float32Array(48);
	const bins = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
	let L = 0,
		vivid = 0;
	for (let y = 0; y < CHIP; y++)
		for (let x = 0; x < CHIP; x++) {
			const i = (y * CHIP + x) * 3;
			const [l, a, b] = oklab(rgb[i]!, rgb[i + 1]!, rgb[i + 2]!);
			const c = ((y >> 3) * 4 + (x >> 3)) * 3;
			cell[c]! += l;
			cell[c + 1]! += a;
			cell[c + 2]! += b;
			L += l;
			const chroma = Math.hypot(a, b);
			const middle = 1 - Math.max(Math.abs(x - 15.5), Math.abs(y - 15.5)) / 26;
			if (chroma < 0.045) continue;
			const w = chroma * middle;
			vivid += middle;
			const bin = bins[Math.floor(((Math.atan2(b, a) / 6.28319 + 1) % 1) * 24)]!;
			bin[0]! += w;
			bin[1]! += l * w;
			bin[2]! += a * w;
			bin[3]! += b * w;
		}
	for (let i = 0; i < 48; i++)
		sig[i] = Math.max(0, Math.min(255, i % 3 ? 128 + (cell[i]! / 64) * 400 : (cell[i]! / 64) * 255));
	L /= CHIP * CHIP;
	if (vivid < 90) return { sig, color: [L, 0, 0] as const };
	let best = [1e-6, 0, 0, 0];
	bins.forEach((bin, i) => {
		const n = bins[(i + 1) % 24]!;
		const sum = bin.map((v, k) => v + n[k]!);
		if (sum[0]! > best[0]!) best = sum;
	});
	return { sig, color: [best[1]! / best[0]!, best[2]! / best[0]!, best[3]! / best[0]!] as const };
};

// ---- pixels ------------------------------------------------------------------------------------------------------

/** Undo the filters of a small 8 bit PNG. Enough for our own 32 x 32 chips. */
export const unpng = (png: Buffer, size: number): Uint8Array => {
	let at = 8,
		type = 2;
	const parts: Buffer[] = [];
	while (at < png.length) {
		const n = png.readUInt32BE(at);
		const t = png.toString("latin1", at + 4, at + 8);
		if (t === "IHDR") type = png[at + 17]!;
		if (t === "IDAT") parts.push(png.subarray(at + 8, at + 8 + n));
		at += n + 12;
	}
	const bpp = type === 6 ? 4 : type === 2 ? 3 : type === 4 ? 2 : 1;
	const raw = inflateSync(Buffer.concat(parts));
	const row = size * bpp;
	const out = new Uint8Array(size * size * 3);
	const px = new Uint8Array(size * row);
	for (let y = 0; y < size; y++) {
		const f = raw[y * (row + 1)];
		for (let x = 0; x < row; x++) {
			const v = raw[y * (row + 1) + 1 + x]!;
			const a = x >= bpp ? px[y * row + x - bpp]! : 0;
			const b = y ? px[(y - 1) * row + x]! : 0;
			const c = y && x >= bpp ? px[(y - 1) * row + x - bpp]! : 0;
			let p = 0;
			if (f === 1) p = a;
			else if (f === 2) p = b;
			else if (f === 3) p = (a + b) >> 1;
			else if (f === 4) {
				const q = a + b - c;
				const pa = Math.abs(q - a),
					pb = Math.abs(q - b),
					pc = Math.abs(q - c);
				p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
			}
			px[y * row + x] = v + p;
		}
	}
	for (let i = 0; i < size * size; i++)
		for (let k = 0; k < 3; k++) {
			const v = px[i * bpp + (bpp > 2 ? k : 0)]!;
			out[i * 3 + k] =
				bpp === 4 || bpp === 2
					? Math.round((v * px[i * bpp + bpp - 1]!) / 255 + 17 * (1 - px[i * bpp + bpp - 1]! / 255))
					: v;
		}
	return out;
};
export const look = async (bytes: Uint8Array) => {
	const image = new BunImage(bytes, { maxPixels: 200_000_000 });
	const { width, height } = await image.metadata();
	if (width * height > 200_000_000) throw Error("Image too large");
	const thumb: Buffer = await new BunImage(bytes, { maxPixels: 200_000_000 })
		.resize(THUMB, THUMB, { fit: "inside", withoutEnlargement: true })
		.webp({ quality: 78 })
		.buffer();
	const png: Buffer = await new BunImage(thumb)
		.resize(CHIP, CHIP, { fit: "fill" })
		.png({ compressionLevel: 1 })
		.buffer();
	const chip = unpng(Buffer.from(png), CHIP);
	const { sig, color } = describe(chip);
	return { w: width as number, h: height as number, thumb, chip, sig, color: color.map((v) => v.toFixed(3)).join(" ") };
};

// ---- words inside pictures ---------------------------------------------------------------------------------------

const exifText = (b: Buffer): string[] => {
	const le = b.toString("latin1", 0, 2) === "II";
	const u16 = (o: number) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
	const u32 = (o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
	const found: string[] = [];
	const visit = (at: number, depth: number) => {
		for (let i = 0, n = u16(at); i < n; i++) {
			const e = at + 2 + i * 12;
			const tag = u16(e),
				type = u16(e + 2),
				count = u32(e + 4);
			if (tag === 0x8769 && depth < 2) visit(u32(e + 8), depth + 1);
			if (tag !== 0x9286 && tag !== 0x010e) continue;
			const from = count > 4 ? u32(e + 8) : e + 8;
			let s = b.subarray(from, from + count);
			if (tag === 0x9286 && type === 7) {
				const head = s.toString("latin1", 0, 7);
				s = s.subarray(8);
				found.unshift((head === "UNICODE" ? s.toString("utf16le") : s.toString("utf8")).replace(/\0+$/, ""));
			} else found.push(s.toString("utf8").replace(/\0+$/, ""));
		}
	};
	visit(u32(4), 0);
	return found;
};
const embedded = (b: Buffer): Record<string, string> => {
	const out: Record<string, string> = {};
	try {
		if (b.readUInt16BE(0) === 0xffd8) {
			for (let at = 2; at + 4 < b.length && b[at] === 0xff && b[at + 1] !== 0xda; at += 2 + b.readUInt16BE(at + 2))
				if (b[at + 1] === 0xe1 && b.toString("latin1", at + 4, at + 8) === "Exif")
					out.exif = exifText(b.subarray(at + 10))[0] ?? "";
		} else if (b.toString("latin1", 8, 12) === "WEBP") {
			for (let at = 12; at + 8 < b.length;) {
				const n = b.readUInt32LE(at + 4);
				if (b.toString("latin1", at, at + 4) === "EXIF") {
					const skip = b.toString("latin1", at + 8, at + 12) === "Exif" ? 6 : 0;
					out.exif = exifText(b.subarray(at + 8 + skip, at + 8 + n))[0] ?? "";
				}
				at += 8 + n + (n & 1);
			}
		}
	} catch {
		/* damaged metadata is not a damaged picture */
	}
	return out;
};

async function metadata(b: Buffer) {
	const tags = embedded(b);
	const chunks = b[0] === 137 ? (await extractPngTextChunks(b)).textChunks : [];
	for (const { keyword, text } of chunks) tags[keyword] = text;
	if (tags.exif) tags.parameters = tags.exif;
	if (!Object.keys(tags).length && !b.includes("c2pa")) return {};
	const decoded = recipe(tags);
	const parsed = await runParsers(tags);
	const png = chunks.length && !parsed ? (await extractAIMetadataFromChunks(chunks)).aiMetadata : undefined;
	const prompt = decoded.prompt || parsed?.common.prompt || png?.prompt || tags.Description || tags.Comment;
	const model = decoded.model || parsed?.common.model || png?.model;
	const seed = decoded.seed || parsed?.common.seed || png?.seed;
	const provenance = b.includes("c2pa") ? await extractC2PAData(b) : null;
	return {
		prompt: typeof prompt === "string" ? prompt : undefined,
		model: typeof model === "string" ? model : undefined,
		seed: seed == null ? undefined : String(seed),
		extra: provenance?.claimChain?.[0]?.softwareAgent,
	};
}
const recipe = (t: Record<string, string>): Pick<Read, "prompt" | "model" | "seed"> => {
	if (t.prompt?.startsWith("{")) {
		try {
			const nodes = Object.values(JSON.parse(t.prompt)) as { class_type: string; inputs: Record<string, any> }[];
			const by = (c: string) => nodes.find((n) => n.class_type.startsWith(c))?.inputs;
			const sampler = by("KSampler");
			const graph = JSON.parse(t.prompt);
			return {
				prompt: graph[sampler?.positive?.[0]]?.inputs?.text ?? by("CLIPTextEncode")?.text,
				model: by("CheckpointLoader")?.ckpt_name?.replace(/\.\w+$/, ""),
				seed: String(sampler?.seed ?? ""),
			};
		} catch {
			return {};
		}
	}
	const s = t.parameters ?? t.exif;
	if (!s) return {};
	return {
		prompt: s.split(/\nNegative prompt:|\nSteps:/)[0]!.trim(),
		model: /Model: ([^,\n]+)/.exec(s)?.[1],
		seed: /Seed: (\d+)/.exec(s)?.[1],
	};
};

// ---- every kind --------------------------------------------------------------------------------------------------

const plain = (e: unknown, size: number): string => {
	if (size === 0) return "Empty file";
	const s = String(e);
	if (/unrecognis|unrecogniz|unknown|unsupported|format/i.test(s)) return "Not a picture, whatever its name says";
	return "Damaged file";
};

export const readFile = async (path: string, kind: Kind, size: number): Promise<Read> => {
	const file = Bun.file(path);
	const whole = size <= 64 * 1024 * 1024;
	const bytes = Buffer.from(
		await (whole ? file : new Blob([file.slice(0, 1 << 20), file.slice(size - (1 << 20))])).arrayBuffer(),
	);
	const fp = `${size.toString(36)}-${Bun.hash.xxHash64(bytes).toString(36)}`;
	try {
		if (size === 0) return { w: 4, h: 3, fp, err: "Empty file" };
		if (kind === "picture") {
			const picture = await look(whole ? bytes : Buffer.from(await file.arrayBuffer()));
			return { fp, ...picture, ...(await metadata(bytes).catch(() => ({}))) };
		}
		if (kind === "clip" || kind === "sound") {
			// MP4 comments are searchable even when WebCodecs cannot decode a frame.
			const tag = bytes.indexOf(Buffer.from([169, 99, 109, 116]));
			let prompt: string | undefined;
			if (tag >= 4 && tag + 20 <= bytes.length && bytes.toString("ascii", tag + 8, tag + 12) === "data") {
				const length = bytes.readUInt32BE(tag + 4);
				if (length > 16 && length <= 65536 && tag + 4 + length <= bytes.length)
					prompt = bytes.toString("utf8", tag + 20, tag + 4 + length);
			}
			return { w: kind === "clip" ? 16 : 3, h: kind === "clip" ? 9 : 2, fp, prompt };
		}
		if (kind === "model") return bytes.length > 100 ? { w: 4, h: 5, fp } : { w: 4, h: 5, fp, err: "Damaged file" };
		if (kind === "data") {
			const text = bytes.toString("utf8");
			try {
				JSON.parse(text);
			} catch {
				return { w: 4, h: 5, fp, err: "Not valid JSON", extra: text.slice(0, 400) };
			}
			return { w: 4, h: 5, fp, extra: text.replace(/\s+/g, " ").slice(0, 500) };
		}
		if (path.toLowerCase().endsWith(".pdf"))
			return {
				w: 420,
				h: 595,
				fp,
				extra: [...bytes.toString("latin1").matchAll(/\(([^()]{3,90})\) Tj/g)]
					.map((m) => m[1])
					.join("\n")
					.slice(0, 500),
			};
		return { w: 4, h: 5, fp, extra: bytes.toString("utf8").slice(0, 600) };
	} catch (e) {
		return { w: 4, h: 3, fp, err: plain(e, size) };
	}
};
