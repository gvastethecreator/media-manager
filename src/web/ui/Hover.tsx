import { Verdict } from "./Take";
import { useEffect, useRef } from "react";
import { type Item, thumbUrl } from "../data";
import { drawTile, isDrawn } from "../tiles";
import { wall, ui, openOne } from "../state";
export function Tile({ it }: { it: Item }) {
	const ref = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const c = ref.current!;
		if (isDrawn(it))
			void drawTile(it, it.kind === "sound" && c.closest("#hold") ? 8 : 3).then((t) => {
				c.width = t.width;
				c.height = t.height;
				c.getContext("2d")!.drawImage(t, 0, 0);
			});
		else
			void thumbUrl(it).then((url) => {
				const im = new Image();
				im.onload = () => {
					c.width = im.width;
					c.height = im.height;
					c.getContext("2d")!.drawImage(im, 0, 0);
				};
				im.src = url;
			});
	}, [it, it.read, it.extra]);
	return <canvas ref={ref} aria-label={it.err || it.name} />;
}
const pointers = new Map<number, number[]>();
let moved = false,
	x = 0,
	y = 0;
function point(e: React.MouseEvent) {
	const r = wall.canvas.getBoundingClientRect();
	return [e.clientX - r.left, e.clientY - r.top];
}
function distance() {
	const [a, b] = [...pointers.values()];
	return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
function hover(it: Item | null) {
	if (wall.hover !== it) {
		wall.hover = it;
		wall.wake();
		wall.video(it);
		ui.render();
	}
}
export const gestures: React.HTMLAttributes<HTMLElement> = {
	onPointerDown(e) {
		if ((e.target as Element).closest("button")) return;
		e.currentTarget.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, point(e));
		moved = pointers.size > 1;
	},
	onPointerMove(e) {
		const p = point(e),
			old = pointers.get(e.pointerId);
		if (old) {
			const before = pointers.size === 2 ? distance() : 0;
			if (!moved && Math.hypot(old[0] - p[0], old[1] - p[1]) < 5) return;
			moved = true;
			pointers.set(e.pointerId, p);
			hover(null);
			if (before) {
				const [a, b] = [...pointers.values()];
				wall.zoom(distance() / before, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
			} else if (wall.target.z > 1) wall.pan(p[0] - old[0], p[1] - old[1]);
		} else if (e.pointerType === "mouse" && !(e.target as Element).closest("button")) {
			[x, y] = p;
			wall.focus = null;
			hover(wall.pick(x, y));
		}
	},
	onPointerUp(e) {
		if (pointers.delete(e.pointerId) && !moved) {
			const [a, b] = point(e),
				it = wall.pick(a, b);
			if (it) openOne(it);
		}
	},
	onPointerCancel(e) {
		pointers.delete(e.pointerId);
	},
	onPointerLeave() {
		hover(null);
	},
	onWheel(e) {
		const [a, b] = point(e);
		hover(null);
		wall.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0022)), a, b);
	},
};
export function Hover() {
	const it = wall?.hover ?? wall?.focus,
		r = it && wall.screenRect(it);
	if (!it || !r || ui.one || innerWidth < 720) return null;
	if (Math.max(r.w, r.h) > 150)
		return wall.hover && Math.min(r.w, r.h) >= 96 ? (
			<div id="quick" style={{ left: r.x + r.w / 2 - 74, top: Math.min(wall.H, r.y + r.h) - 46 }}>
				<Verdict it={it} quick />
			</div>
		) : null;
	const k = 230 / Math.max(it.w, it.h),
		w = k * it.w,
		h = k * it.h;
	const a = wall.hover ? x : r.x + r.w,
		b = wall.hover ? y : r.y + r.h / 2;
	return (
		<div
			id="loupe"
			style={{
				left: a + w + 40 > wall.W ? a - w - 34 : a + 22,
				top: Math.max(6, Math.min(b - h / 2, wall.H - h - 75)),
			}}
		>
			<div id="loupe-pic" style={{ width: w, height: h }}>
				<Tile it={it} />
			</div>
			<p>
				<b>{it.name.replace(/\.\w+$/, "")}</b>
				<small>{it.err || it.phrases.slice(1, 3).join(", ") || it.dir}</small>
			</p>
		</div>
	);
}
