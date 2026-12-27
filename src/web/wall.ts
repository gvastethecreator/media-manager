// The table itself. One WebGL2 draw call for any number of pictures; marks and outlines on a 2D canvas above it.
import { type Item, lib, midUrl, thumbBlobs } from "./data";
import type { Placed } from "./layout";
import type { Marks } from "./marks";
import { drawTile, isDrawn } from "./tiles";

const CELL = 186,
	PER = 11,
	LAYERS = 9,
	SLOTS = PER * PER * LAYERS;
const F = 16; // floats per picture: from rect, to rect, chip, thumb, alpha from/to, born, ready, thumb w/h
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 q; layout(location=1) in vec4 a; layout(location=2) in vec4 b; layout(location=3) in vec4 s; layout(location=4) in vec4 e;
uniform vec3 cam; uniform vec2 res; uniform float t; uniform float now;
out vec2 uv; flat out vec4 S; flat out vec4 E; out float al;
float ease(float x){ x = clamp(x, 0., 1.); return 1. - pow(1. - x, 4.); }
void main(){
	float h = fract(sin(s.x * 12.9898) * 43758.5453);
	float k = t >= 1. ? 1. : ease(t * 1.28 - h * .28);
	vec4 r = mix(a, b, k);
	vec2 p = ((r.xy + q * r.zw) - cam.xy) * cam.z;
	gl_Position = vec4(p / res * 2. - 1., 0., 1.) * vec4(1., -1., 1., 1.);
	uv = q; S = s; E = e; al = mix(s.z, s.w, k);
}`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec2 uv; flat in vec4 S; flat in vec4 E; in float al;
uniform sampler2DArray chips; uniform sampler2DArray thumbs; uniform float now; uniform float C; uniform float fade;
out vec4 o;
void main(){
	int cper = int(2048. / C + 0.5); int ci = int(S.x + 0.5);
	int layer = ci / (cper * cper); int cn = ci - layer * (cper * cper);
	vec2 c = vec2(float(cn % cper), float(cn / cper));
	float fw = clamp(max(length(dFdx(uv * C)), length(dFdy(uv * C))), 1., 4.) * .5;
	vec3 col = texture(chips, vec3((c * C + clamp(uv * C, fw, C - fw)) / 2048., float(layer))).rgb;
	float dev = E.x < 0. ? 0. : clamp((now - E.x) / .75, 0., 1.);
	if (S.y >= 0.) {
		int ti = int(S.y + 0.5); int tl = ti / ${PER * PER}; int tn = ti - tl * ${PER * PER};
		vec2 tc = vec2(float(tn % ${PER}), float(tn / ${PER})) * ${CELL}.;
		vec3 th = texture(thumbs, vec3((tc + clamp(uv * E.zw, vec2(.5), E.zw - .5)) / 2048., float(tl))).rgb;
		col = mix(col, th, clamp((now - E.y) / .16, 0., 1.));
	}
	// A print coming up in the tray: dark first, then the whole range.
	col = mix(vec3(.115), pow(col, vec3(1. + 2.6 * (1. - dev))), smoothstep(0., .8, dev));
	o = vec4(col, 1.) * al * fade;
}`;

export interface Camera {
	x: number;
	y: number;
	z: number;
}

export class Wall {
	W = 1;
	H = 1;
	dpr = 1;
	cam: Camera = { x: 0, y: 0, z: 1 };
	private goal: Camera | null = null;
	placed: Placed = { blocks: [], rect: new Float32Array(0), items: [] };
	focus: Item | null = null;
	hover: Item | null = null;
	fade = 1;
	marks!: Marks;
	calm = matchMedia("(prefers-reduced-motion: reduce)");
	onFrame = () => {};
	onSettle = () => {};
	onLost = () => {};
	private gl: WebGL2RenderingContext | null;
	private ink: CanvasRenderingContext2D;
	private buf!: WebGLBuffer;
	private u: Record<string, WebGLUniformLocation> = {};
	private chipTex!: WebGLTexture;
	private thumbTex!: WebGLTexture;
	private chipLayers = 0;
	private data = new Float32Array(0);
	private count = 0;
	private upload = false;
	private at = new Map<number, number>(); // slot of an item in `data`
	private born = new Float32Array(1024).fill(-1);
	private slotOf = new Map<number, number>();
	private owner = new Int32Array(SLOTS).fill(-1);
	private used = new Float64Array(SLOTS);
	private size = new Float32Array(SLOTS * 2);
	private ready = new Float32Array(SLOTS);
	private asking = new Set<number>();
	private t0 = 0;
	private ms = 0;
	private moving = false;
	private raf = 0;
	private settle = 0;
	private strokes = new Map<number, number>();
	private mids: HTMLElement;
	private mid = new Map<number, HTMLElement>();
	private plainChips: OffscreenCanvas[] = [];

	constructor(
		readonly canvas: HTMLCanvasElement,
		readonly over: HTMLCanvasElement,
		mids: HTMLElement,
	) {
		this.mids = mids;
		this.gl = new URLSearchParams(location.search).has("nogl")
			? null
			: canvas.getContext("webgl2", {
					antialias: true,
					alpha: true,
					premultipliedAlpha: true,
					powerPreference: "low-power",
				});
		this.ink = over.getContext("2d")!;
		if (this.gl) this.setup(this.gl);
		// The driver can take the picture memory back at any time. Ask for it again and fill it.
		canvas.addEventListener("webglcontextlost", (e) => {
			e.preventDefault();
		});
		canvas.addEventListener("webglcontextrestored", () => {
			this.setup(this.gl!);
			this.chipLayers = 0;
			this.onLost();
		});
	}
	get webgl() {
		return !!this.gl;
	}
	private setup(gl: WebGL2RenderingContext) {
		const p = gl.createProgram()!;
		for (const [t, s] of [
			[gl.VERTEX_SHADER, VS],
			[gl.FRAGMENT_SHADER, FS],
		] as const) {
			const h = gl.createShader(t)!;
			gl.shaderSource(h, s);
			gl.compileShader(h);
			if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h) ?? "");
			gl.attachShader(p, h);
		}
		gl.linkProgram(p);
		gl.useProgram(p);
		for (const n of ["cam", "res", "t", "now", "chips", "thumbs", "C", "fade"])
			this.u[n] = gl.getUniformLocation(p, n)!;
		const quad = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, quad);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		this.buf = gl.createBuffer()!;
		gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
		for (let k = 0; k < 4; k++) {
			gl.enableVertexAttribArray(1 + k);
			gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, F * 4, k * 16);
			gl.vertexAttribDivisor(1 + k, 1);
		}
		this.thumbTex = gl.createTexture()!;
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.thumbTex);
		gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 2048, 2048, LAYERS);
		for (const [k, v] of [
			[gl.TEXTURE_MIN_FILTER, gl.LINEAR],
			[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
			[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
			[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
		] as const)
			gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
		// Touch every layer once: without this the first picture put in a new layer comes out black on some drivers.
		for (let l = 0; l < LAYERS; l++)
			gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 2047, 2047, l, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
		gl.uniform1i(this.u.chips!, 0);
		gl.uniform1i(this.u.thumbs!, 1);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.clearColor(0, 0, 0, 0);
	}
	/** Room for n chips. Keeps what is already there only on first use, so ask for spare room. */
	private room(n: number) {
		const per = (2048 / lib.chipSize) ** 2;
		const need = Math.ceil((n * 1.15 + 200) / per);
		if (need <= this.chipLayers) return false;
		if (this.gl) {
			const gl = this.gl;
			gl.activeTexture(gl.TEXTURE0);
			this.chipTex = gl.createTexture()!;
			gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.chipTex);
			gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 3, gl.RGB565, 2048, 2048, need);
			for (const [k, v] of [
				[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
				[gl.TEXTURE_MAX_LEVEL, 2],
				[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
				[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
				[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
			] as const)
				gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
			gl.uniform1f(this.u.C!, lib.chipSize);
		} else while (this.plainChips.length < need) this.plainChips.push(new OffscreenCanvas(2048, 2048));
		this.chipLayers = need;
		return true;
	}
	reset(chips: Uint16Array[]) {
		this.chipLayers = 0;
		this.at.clear();
		this.count = 0;
		this.placed = { blocks: [], rect: new Float32Array(0), items: [] };
		this.slotOf.clear();
		this.owner.fill(-1);
		this.asking.clear();
		this.born = new Float32Array(Math.max(1024, lib.items.length * 1.3)).fill(-1);
		this.room(lib.items.length);
		if (!chips[0]) return;
		const S = lib.chipSize;
		const n = lib.items.length;
		const now = this.now();
		for (let i = 0; i < n; i++) {
			const it = lib.items[i]!;
			if (it.lab && it.read) {
				this.put(i, chips[0].subarray(i * S * S, (i + 1) * S * S));
				this.born[i] = this.calm.matches ? 0 : now + (i / n) * 0.55;
			}
		}
	}
	private stale = false;
	private mipAt = 0;
	private put(i: number, px: Uint16Array) {
		this.stale = !!this.gl;
		const S = lib.chipSize;
		const per = 2048 / S;
		const l = Math.floor(i / (per * per));
		const n = i % (per * per);
		const x = (n % per) * S,
			y = Math.floor(n / per) * S;
		if (this.gl) {
			const gl = this.gl;
			gl.activeTexture(gl.TEXTURE0);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
			gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, l, S, S, 1, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, px);
			return;
		}
		const c = this.plainChips[l]!.getContext("2d")!;
		const im = c.createImageData(S, S);
		for (let k = 0; k < S * S; k++) {
			const v = px[k]!;
			im.data[k * 4] = (v >> 11) << 3;
			im.data[k * 4 + 1] = ((v >> 5) & 63) << 2;
			im.data[k * 4 + 2] = (v & 31) << 3;
			im.data[k * 4 + 3] = 255;
		}
		c.putImageData(im, x, y);
	}
	chip(i: number, px: Uint16Array) {
		if (i >= this.born.length) {
			const b = new Float32Array(Math.ceil(i * 1.5)).fill(-1);
			b.set(this.born);
			this.born = b;
		}
		this.put(i, px);
		this.born[i] = this.calm.matches ? 0.01 : this.now();
		const a = this.at.get(i);
		if (a !== undefined) {
			this.data[a * F + 12] = this.born[i]!;
			this.upload = true;
		}
		this.wake(1);
	}
	/** Files found after the start may need a bigger texture; the chips already read are asked for again. */
	needsReload() {
		return this.room(lib.next);
	}
	now() {
		return performance.now() / 1000;
	}
	resize() {
		const r = this.canvas.parentElement!.getBoundingClientRect();
		this.dpr = Math.min(2, devicePixelRatio || 1);
		this.W = r.width;
		this.H = r.height;
		for (const c of [this.canvas, this.over]) {
			c.width = Math.round(r.width * this.dpr);
			c.height = Math.round(r.height * this.dpr);
		}
		this.wake();
	}

	show(p: Placed, ms = 620) {
		if (this.calm.matches) ms = 0;
		const k = this.progress();
		const before = new Map<number, number[]>();
		for (const [i, a] of this.at) {
			const o = a * F;
			const d = this.data;
			if ((d[o + 11]! || k < 1) && d[o + 11]! + d[o + 10]! > 0)
				before.set(
					i,
					[0, 1, 2, 3].map((q) => d[o + q]! + (d[o + 4 + q]! - d[o + q]!) * k),
				);
		}
		const stay = new Set(p.items.map((it) => it.i));
		const gone = ms ? [...before.keys()].filter((i) => !stay.has(i)) : [];
		const n = p.items.length + gone.length;
		if (this.data.length < n * F) this.data = new Float32Array(Math.ceil(n * 1.2) * F);
		this.at.clear();
		this.count = n;
		const d = this.data;
		let o = 0;
		// The ones that leave are drawn first, under the ones that stay.
		for (const i of gone) {
			const b = before.get(i)!;
			const cx = b[0]! + b[2]! / 2,
				cy = b[1]! + b[3]! / 2;
			d.set([...b, cx, cy, 0, 0, i, -1, 1, 0, this.born[i] ?? -1, 0, 0, 0] as number[], o);
			this.at.set(i, o / F);
			o += F;
		}
		p.items.forEach((it, j) => {
			const r = p.rect;
			const x = r[j * 4]!,
				y = r[j * 4 + 1]!,
				w = r[j * 4 + 2]!,
				h = r[j * 4 + 3]!;
			const b = before.get(it.i);
			const s = this.slotOf.get(it.i);
			d[o] = b ? b[0]! : x + w / 2;
			d[o + 1] = b ? b[1]! : y + h / 2;
			d[o + 2] = b ? b[2]! : 0;
			d[o + 3] = b ? b[3]! : 0;
			d[o + 4] = x;
			d[o + 5] = y;
			d[o + 6] = w;
			d[o + 7] = h;
			d[o + 8] = it.i;
			d[o + 9] = s ?? -1;
			d[o + 10] = b ? 1 : 0;
			d[o + 11] = 1;
			d[o + 12] =
				this.gl && it.read && !it.lab && isDrawn(it) ? (s === undefined ? -1 : 0.01) : (this.born[it.i] ?? -1);
			d[o + 13] = s === undefined ? 0 : this.ready[s]!;
			d[o + 14] = s === undefined ? 0 : this.size[s * 2]!;
			d[o + 15] = s === undefined ? 0 : this.size[s * 2 + 1]!;
			this.at.set(it.i, o / F);
			o += F;
		});
		this.placed = p;
		this.upload = true;
		this.t0 = performance.now();
		this.ms = ms;
		this.hideMids();
		this.wake();
	}
	private progress() {
		return this.ms ? Math.min(1, (performance.now() - this.t0) / this.ms) : 1;
	}
	get still() {
		return this.progress() >= 1 && !this.goal;
	}

	// ---- camera
	private clamp(c: Camera) {
		const z = Math.min(60, Math.max(1, c.z));
		const w = this.W / z,
			h = this.H / z;
		return { z, x: Math.min(this.W - w, Math.max(0, c.x)), y: Math.min(this.H - h, Math.max(0, c.y)) };
	}
	fly(c: Camera, quick = false) {
		this.goal = this.clamp(c);
		if (this.calm.matches || quick) {
			this.cam = this.goal;
			this.goal = null;
		}
		this.wake();
	}
	get target() {
		return this.goal ?? this.cam;
	}
	zoom(f: number, sx = this.W / 2, sy = this.H / 2) {
		const c = this.target;
		const z = Math.min(60, Math.max(1, c.z * f));
		const wx = c.x + sx / c.z,
			wy = c.y + sy / c.z;
		this.fly({ z, x: wx - sx / z, y: wy - sy / z });
	}
	pan(dx: number, dy: number) {
		const c = this.target;
		this.fly({ z: c.z, x: c.x - dx / c.z, y: c.y - dy / c.z }, true);
	}
	fit() {
		this.fly({ x: 0, y: 0, z: 1 });
	}
	/** Bring one picture to a size worth looking at. */
	near(it: Item, size = 0) {
		const r = this.rectOf(it);
		if (!r) return;
		const z = size ? Math.max(this.target.z, size / Math.max(r[2]!, r[3]!)) : this.target.z;
		const w = this.W / z,
			h = this.H / z;
		const c = this.target;
		const inside =
			r[0]! > c.x && r[1]! > c.y && r[0]! + r[2]! < c.x + this.W / c.z && r[1]! + r[3]! < c.y + this.H / c.z;
		if (inside && z === c.z) return this.wake();
		this.fly({ z, x: r[0]! + r[2]! / 2 - w / 2, y: r[1]! + r[3]! / 2 - h / 2 });
	}
	rectOf(it: Item): number[] | null {
		const a = this.at.get(it.i);
		if (a === undefined) return null;
		const o = a * F + 4;
		return [this.data[o]!, this.data[o + 1]!, this.data[o + 2]!, this.data[o + 3]!];
	}
	screenRect(it: Item) {
		const r = this.rectOf(it);
		if (!r) return null;
		const { x, y, z } = this.cam;
		return { x: (r[0]! - x) * z, y: (r[1]! - y) * z, w: r[2]! * z, h: r[3]! * z };
	}
	pick(sx: number, sy: number): Item | null {
		const { x, y, z } = this.cam;
		const wx = x + sx / z,
			wy = y + sy / z;
		const r = this.placed.rect;
		const pad = 0.8 / z;
		for (let j = 0, o = 0; o < r.length; j++, o += 4)
			if (
				wx >= r[o]! - pad &&
				wy >= r[o + 1]! - pad &&
				wx <= r[o]! + r[o + 2]! + pad &&
				wy <= r[o + 1]! + r[o + 3]! + pad
			)
				return this.placed.items[j]!;
		return null;
	}
	/** The closest picture in a direction, for the arrow keys. */
	step(dx: number, dy: number): Item | null {
		const p = this.placed;
		if (!p.items.length) return null;
		const a = this.focus && this.rectOf(this.focus);
		if (!a) {
			return this.pick(this.W / 2, this.H / 2) ?? p.items[0]!;
		}
		const ax = a[0]! + a[2]! / 2,
			ay = a[1]! + a[3]! / 2;
		let best: Item | null = null;
		let bd = 1e9;
		for (let j = 0, o = 0; o < p.rect.length; j++, o += 4) {
			const x = p.rect[o]! + p.rect[o + 2]! / 2 - ax,
				y = p.rect[o + 1]! + p.rect[o + 3]! / 2 - ay;
			const f = x * dx + y * dy;
			const s = Math.abs(x * dy) + Math.abs(y * dx);
			if (f <= Math.min(a[2]!, a[3]!) * 0.3) continue;
			const d = f + s * 2.6;
			if (d < bd) {
				bd = d;
				best = p.items[j]!;
			}
		}
		return best;
	}

	// ---- frames
	private sleep = 0;
	wake(s = 0) {
		if (s) this.sleep = Math.max(this.sleep, this.now() + s);
		if (!this.raf) this.raf = requestAnimationFrame(() => this.frame());
		clearTimeout(this.settle);
		this.settle = window.setTimeout(() => this.settled(), 110);
	}
	private frame() {
		this.raf = 0;
		const k = this.progress();
		let more = k < 1 || this.now() < this.sleep;
		if (this.goal) {
			const g = this.goal,
				c = this.cam;
			const e = 0.24;
			this.cam = { z: c.z * (g.z / c.z) ** e, x: c.x + (g.x - c.x) * e, y: c.y + (g.y - c.y) * e };
			if (
				Math.abs(g.z / this.cam.z - 1) < 0.002 &&
				Math.abs(g.x - this.cam.x) * g.z < 0.3 &&
				Math.abs(g.y - this.cam.y) * g.z < 0.3
			) {
				this.cam = g;
				this.goal = null;
			}
			more = true;
		}
		if (this.gl && this.stale && this.now() > this.mipAt) {
			this.gl.activeTexture(this.gl.TEXTURE0);
			this.gl.generateMipmap(this.gl.TEXTURE_2D_ARRAY);
			this.stale = false;
			this.mipAt = this.now() + 0.4;
		}
		if (this.stale) more = true;
		if (this.gl) this.drawGl(this.gl, k);
		else this.drawPlain(k);
		more = this.drawInk(k) || more;
		this.mids.style.transform = `scale(${this.cam.z}) translate(${-this.cam.x}px, ${-this.cam.y}px)`;
		this.onFrame();
		if (more) this.wake();
	}
	private drawGl(gl: WebGL2RenderingContext, k: number) {
		gl.viewport(0, 0, this.canvas.width, this.canvas.height);
		gl.clear(gl.COLOR_BUFFER_BIT);
		if (!this.count) return;
		if (this.upload) {
			gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
			gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, this.count * F), gl.DYNAMIC_DRAW);
			this.upload = false;
		}
		gl.uniform3f(this.u.cam!, this.cam.x, this.cam.y, this.cam.z);
		gl.uniform2f(this.u.res!, this.W, this.H);
		gl.uniform1f(this.u.t!, k);
		gl.uniform1f(this.u.now!, this.now() + (this.calm.matches ? 1 : 0));
		gl.uniform1f(this.u.fade!, this.fade);
		gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
	}
	/** Without WebGL: same rectangles, drawn one by one, and no thumbs between the chip and the picture. */
	private drawPlain(k: number) {
		const c = this.canvas.getContext("2d")!;
		c.setTransform(1, 0, 0, 1, 0, 0);
		c.clearRect(0, 0, this.canvas.width, this.canvas.height);
		c.globalAlpha = this.fade;
		const S = lib.chipSize,
			per = 2048 / S;
		const d = this.data;
		const e = 1 - (1 - k) ** 4;
		const z = this.cam.z * this.dpr;
		for (let j = 0, o = 0; j < this.count; j++, o += F) {
			const r = [0, 1, 2, 3].map((q) => d[o + q]! + (d[o + 4 + q]! - d[o + q]!) * e);
			const i = d[o + 8]!;
			const x = (r[0]! - this.cam.x) * z,
				y = (r[1]! - this.cam.y) * z,
				w = r[2]! * z,
				h = r[3]! * z;
			if (x > this.canvas.width || y > this.canvas.height || x + w < 0 || y + h < 0) continue;
			const n = i % (per * per);
			if (d[o + 12]! < 0) {
				c.fillStyle = "#1d1d1d";
				c.fillRect(x, y, w, h);
			} else
				c.drawImage(
					this.plainChips[Math.floor(i / (per * per))]!,
					(n % per) * S,
					Math.floor(n / per) * S,
					S,
					S,
					x,
					y,
					w,
					h,
				);
		}
	}

	// ---- wax pencil
	stroke(it: Item) {
		this.strokes.set(it.i, performance.now());
		this.wake(0.5);
	}
	private drawInk(k: number) {
		const c = this.ink;
		const D = this.dpr;
		c.setTransform(D, 0, 0, D, 0, 0);
		c.clearRect(0, 0, this.W, this.H);
		if (this.fade < 0.5) return false;
		let busy = false;
		const z = this.cam.z;
		if (k >= 1)
			for (const it of this.marks.marked) {
				const a = this.at.get(it.i);
				if (a === undefined || !this.data[a * F + 11]) continue;
				const o = a * F + 4;
				const R = this.data;
				const kept = this.marks.isKept(it);
				const out = !kept && this.marks.isOut(it);
				if (!kept && !out) continue;
				const x = (R[o]! - this.cam.x) * z,
					y = (R[o + 1]! - this.cam.y) * z,
					w = R[o + 2]! * z,
					h = R[o + 3]! * z;
				if (x > this.W || y > this.H || x + w < 0 || y + h < 0) continue;
				const from = this.strokes.get(it.i);
				const q = from && !this.calm.matches ? Math.min(1, (performance.now() - from) / 300) : 1;
				if (q < 1) busy = true;
				if (kept) wax(c, it.i, x, y, w, h, q);
				else {
					c.fillStyle = "rgba(17,17,17,.74)";
					c.fillRect(x - 0.5, y - 0.5, w + 1, h + 1);
					slash(c, it.i, x, y, w, h, q);
				}
			}
		for (const [it, color, lw] of [
			[this.hover, "rgba(255,255,255,.75)", 1.5],
			[this.focus, "#fff", 2.5],
		] as const) {
			if (!it || (it === this.focus && it === this.hover && lw < 2)) continue;
			const r = this.screenRect(it);
			if (!r || k < 1) continue;
			const g = lw < 2 ? 1 : 2.5;
			c.strokeStyle = "#111";
			c.lineWidth = lw + 2.5;
			c.strokeRect(r.x - g, r.y - g, r.w + g * 2, r.h + g * 2);
			c.strokeStyle = color;
			c.lineWidth = lw;
			c.strokeRect(r.x - g, r.y - g, r.w + g * 2, r.h + g * 2);
		}
		return busy;
	}

	// ---- detail, only when nothing moves
	private settled() {
		if (this.progress() < 1 || this.goal || this.moving) {
			this.settle = window.setTimeout(() => this.settled(), 90);
			return;
		}
		const { x, y, z } = this.cam;
		const p = this.placed;
		const r = p.rect;
		const want: Item[] = [];
		const big: [Item, number][] = [];
		for (let j = 0, o = 0; o < r.length; j++, o += 4) {
			const sx = (r[o]! - x) * z,
				sy = (r[o + 1]! - y) * z,
				w = r[o + 2]! * z,
				h = r[o + 3]! * z;
			const it = p.items[j]!;
			const L = Math.max(w, h);
			const drawn = it.read && isDrawn(it);
			if (L < 26 && !drawn) continue;
			if (sx > this.W || sy > this.H || sx + w < 0 || sy + h < 0) continue;
			if (want.length < SLOTS && it.read && (!(it.kind === "sound" || it.kind === "clip") || it.dur || it.err))
				want.push(it);
			if (L > 190) big.push([it, j]);
		}
		const t = performance.now();
		const need: Item[] = [];
		for (const it of want) {
			const s = this.slotOf.get(it.i);
			if (s === undefined) {
				if (!this.asking.has(it.i)) need.push(it);
			} else this.used[s] = t;
		}
		if (need.length && this.gl) void this.fetchThumbs(need);
		else if (need.length)
			for (const it of need) {
				if (!isDrawn(it) || this.born[it.i] >= 0 || it.kind === "model") continue;
				this.asking.add(it.i);
				void drawTile(it)
					.then((tile) => {
						const S = lib.chipSize,
							per = 2048 / S,
							n = it.i % (per * per);
						const ctx = this.plainChips[Math.floor(it.i / (per * per))]?.getContext("2d");
						if (!ctx) return;
						ctx.drawImage(tile, (n % per) * S, Math.floor(n / per) * S, S, S);
						this.born[it.i] = 0;
						const a = this.at.get(it.i);
						if (a !== undefined) this.data[a * F + 12] = 0;
						this.wakeQuiet();
					})
					.finally(() => this.asking.delete(it.i));
			}
		this.showMids(big.slice(0, 90));
		this.onSettle();
	}
	private slot() {
		let best = 0;
		let bt = Infinity;
		for (let s = 0; s < SLOTS; s++) {
			if (this.owner[s] === -1) return s;
			if (this.used[s]! < bt) {
				bt = this.used[s]!;
				best = s;
			}
		}
		const old = this.owner[best]!;
		this.slotOf.delete(old);
		const a = this.at.get(old);
		if (a !== undefined) {
			this.data[a * F + 9] = -1;
			this.upload = true;
		}
		return best;
	}
	private place(it: Item, src: ImageBitmap | OffscreenCanvas) {
		const gl = this.gl!;
		const s = this.slot();
		this.owner[s] = it.i;
		this.used[s] = performance.now();
		this.slotOf.set(it.i, s);
		const l = Math.floor(s / (PER * PER)),
			n = s % (PER * PER);
		const w = Math.min(CELL - 1, src.width),
			h = Math.min(CELL - 1, src.height);
		gl.activeTexture(gl.TEXTURE1);
		gl.texSubImage3D(
			gl.TEXTURE_2D_ARRAY,
			0,
			(n % PER) * CELL,
			Math.floor(n / PER) * CELL,
			l,
			w,
			h,
			1,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			src,
		);
		this.size[s * 2] = w;
		this.size[s * 2 + 1] = h;
		this.ready[s] = this.now();
		const a = this.at.get(it.i);
		if (a !== undefined) {
			const o = a * F;
			this.data[o + 9] = s;
			this.data[o + 13] = this.ready[s]!;
			this.data[o + 14] = w;
			this.data[o + 15] = h;
			if (this.data[o + 12]! < 0) this.data[o + 12] = this.now();
			this.upload = true;
		}
	}
	private async fetchThumbs(list: Item[]) {
		for (const it of list) this.asking.add(it.i);
		const jobs: Promise<void>[] = [];
		const done = () => {
			this.wakeQuiet();
		};
		for (const it of list.filter(isDrawn))
			jobs.push(
				drawTile(it)
					.then((c) => {
						this.place(it, c);
						done();
					})
					.catch(() => {}),
			);
		await thumbBlobs(
			list.filter((it) => !isDrawn(it)),
			(it, b) => {
				jobs.push(
					createImageBitmap(b)
						.then((bmp) => {
							this.place(it, bmp);
							bmp.close();
							if (jobs.length % 40 === 0) done();
						})
						.catch(() => {}),
				);
			},
		);
		await Promise.all(jobs);
		for (const it of list) this.asking.delete(it.i);
		done();
	}
	private wakeQuiet() {
		this.sleep = Math.max(this.sleep, this.now() + 0.25);
		if (!this.raf) this.raf = requestAnimationFrame(() => this.frame());
	}
	private hideMids() {
		this.mids.classList.remove("on");
	}
	private showMids(list: [Item, number][]) {
		const keep = new Set(list.map(([it]) => it.i));
		for (const [i, el] of this.mid)
			if (!keep.has(i)) {
				el.remove();
				this.mid.delete(i);
			}
		for (const [it, j] of list) {
			let el = this.mid.get(it.i);
			if (!el) {
				if (isDrawn(it)) {
					const cv = document.createElement("canvas");
					void drawTile(
						it,
						Math.min(
							5,
							(Math.max(this.placed.rect[j * 4 + 2]!, this.placed.rect[j * 4 + 3]!) * this.cam.z * this.dpr) / 184,
						),
					)
						.then((t) => {
							cv.width = t.width;
							cv.height = t.height;
							cv.getContext("2d")!.drawImage(t, 0, 0);
							cv.classList.add("in");
						})
						.catch(() => {});
					el = cv;
				} else if (it.kind === "clip") {
					const v = document.createElement("video");
					v.src = midUrl(it);
					v.muted = true;
					v.loop = true;
					v.playsInline = true;
					v.preload = "metadata";
					v.onloadeddata = () => v.classList.add("in");
					el = v;
				} else {
					const im = document.createElement("img");
					im.decoding = "async";
					im.alt = "";
					im.onload = () => im.classList.add("in");
					im.src = midUrl(it);
					el = im;
				}
				this.mid.set(it.i, el);
				this.mids.append(el);
			}
			const r = this.placed.rect;
			el.style.cssText = `left:${r[j * 4]}px;top:${r[j * 4 + 1]}px;width:${r[j * 4 + 2]}px;height:${r[j * 4 + 3]}px`;
		}
		this.mids.classList.toggle("on", list.length > 0);
	}
	video(it: Item | null) {
		for (const [i, el] of this.mid)
			if (el instanceof HTMLVideoElement) {
				if (!this.calm.matches && it?.i === i) void el.play().catch(() => {});
				else el.pause();
			}
	}
	hold(on: boolean) {
		this.moving = on;
	}
	/** How many pictures one screen shows and how tall their rows are. For the tests. */
	facts() {
		return {
			count: this.placed.items.length,
			blocks: this.placed.blocks.length,
			row: Math.min(...this.placed.blocks.map((b) => b.row)),
			thumbs: this.slotOf.size,
			mids: this.mid.size,
			webgl: this.webgl,
		};
	}
}

const wob = (i: number, k: number) => {
	const s = Math.sin(i * 91.7 + k * 47.3) * 43758.5;
	return s - Math.floor(s) - 0.5;
};
/** A circle made by hand with a wax pencil, a little different every time. */
export const wax = (c: CanvasRenderingContext2D, i: number, x: number, y: number, w: number, h: number, q: number) => {
	c.strokeStyle = "#ffd23f";
	const s = Math.min(w, h);
	if (s < 26) {
		c.lineWidth = Math.max(1.2, s * 0.12);
		c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
		return;
	}
	const rx = w * 0.46,
		ry = h * 0.46,
		cx = x + w / 2,
		cy = y + h / 2;
	const n = 40;
	const turn = 1.12;
	const a0 = -2.2 + wob(i, 1) * 0.8;
	c.lineCap = "round";
	c.lineJoin = "round";
	for (const [pass, lw, al] of [
		[0, Math.min(9, 1.6 + s * 0.022), 1],
		[1, Math.min(4, 0.8 + s * 0.008), 0.55],
	] as const) {
		c.globalAlpha = al;
		c.lineWidth = lw;
		c.beginPath();
		for (let k = 0; k <= n * q; k++) {
			const t = k / n;
			const a = a0 + t * turn * 6.283;
			const g = 1 + (t - 0.5) * 0.09 + wob(i, 3 + (k % 7) + pass) * 0.012 + pass * 0.02;
			const px = cx + Math.cos(a) * rx * g + wob(i, 11) * 5,
				py = cy + Math.sin(a) * ry * g + wob(i, 12) * 5;
			if (k) c.lineTo(px, py);
			else c.moveTo(px, py);
		}
		c.stroke();
	}
	c.globalAlpha = 1;
};
const slash = (c: CanvasRenderingContext2D, i: number, x: number, y: number, w: number, h: number, q: number) => {
	const s = Math.min(w, h);
	c.strokeStyle = "rgba(240,240,240,.8)";
	c.lineWidth = Math.min(6, 1 + s * 0.018);
	c.lineCap = "round";
	c.beginPath();
	c.moveTo(x + w * (0.12 + wob(i, 1) * 0.06), y + h * 0.86);
	c.lineTo(x + w * (0.12 + 0.76 * q), y + h * (0.86 - 0.72 * q));
	c.stroke();
};
