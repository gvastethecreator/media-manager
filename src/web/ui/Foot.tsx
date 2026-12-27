import { Mine } from "./Take";
import { useRef, useMemo, useLayoutEffect, useState } from "react";
import { ui, marks, layouts, setBy, go, num } from "../state";
import { cssOf, lib, hueOf, type Item } from "../data";
import { months, monthLabel } from "../narrow";

function Spectrum() {
	const canvas = useRef<HTMLCanvasElement>(null);
	const order = useMemo(() => {
		const tone = (it: Item) => ({ white: 3, gray: 4, black: 5 })[it.family] ?? hueOf(it);
		return ui.list
			.filter((x) => x.lab)
			.map((it) => ({ it, h: tone(it) }))
			.sort((a, b) => a.h - b.h || a.it.lab![0] - b.it.lab![0]);
	}, [ui.list]);
	useLayoutEffect(() => {
		const cv = canvas.current!,
			ctx = cv.getContext("2d")!;
		cv.width = cv.clientWidth * devicePixelRatio;
		cv.height = cv.clientHeight * devicePixelRatio;
		for (let x = 0; order.length && x < cv.width; x++) {
			ctx.fillStyle = cssOf(order[Math.floor((x * order.length) / cv.width)].it);
			ctx.fillRect(x, 0, 1.5, cv.height);
		}
	}, [order]);
	const families = Array.from(new Set(order.map((x) => x.it.family)));
	const [index, select] = useState(0);
	const selected = families[Math.min(index, families.length - 1)];
	function filter(v: string) {
		ui.steps = ui.steps.filter((s) => s.k !== "color");
		go({ k: "color", v, label: v });
	}
	function color(e: React.MouseEvent<HTMLCanvasElement>) {
		const r = e.currentTarget.getBoundingClientRect();
		return order[Math.floor(((e.clientX - r.left) * order.length) / r.width)]?.it.family;
	}
	return (
		<canvas
			ref={canvas}
			id="spectrum"
			role="slider"
			tabIndex={families.length ? 0 : -1}
			aria-label="Colors on the table"
			aria-valuemin={1}
			aria-valuemax={families.length || 1}
			aria-valuenow={selected ? families.indexOf(selected) + 1 : 1}
			aria-valuetext={selected}
			onKeyDown={(e) => {
				const i = families.indexOf(selected);
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					filter(selected);
				} else if (e.key === "ArrowLeft" || e.key === "ArrowDown") select(Math.max(0, i - 1));
				else if (e.key === "ArrowRight" || e.key === "ArrowUp") select(Math.min(families.length - 1, i + 1));
				else if (e.key === "Home") select(0);
				else if (e.key === "End") select(families.length - 1);
			}}
			onMouseMove={(e) => {
				const c = color(e);
				e.currentTarget.title = c ? c + ", " + num(order.filter((o) => o.it.family === c).length) : "";
			}}
			onClick={(e) => {
				const v = color(e);
				if (v) filter(v);
			}}
		/>
	);
}
function Timeline() {
	const drag = useRef("");
	const [range, set] = useState<string[]>([]);
	const every = useMemo(() => months(lib.items), [lib.sorted]);
	const here = useMemo(() => months(ui.list), [ui.list]);
	const span = Array.from(every.keys()).sort();
	if (span.length) {
		const [fy, fm] = span[0].split("-").map(Number),
			[ly, lm] = span.at(-1)!.split("-").map(Number);
		const start = fy * 12 + fm - 1,
			length = ly * 12 + lm - start;
		if (length <= 60)
			span.splice(
				0,
				span.length,
				...Array.from(
					{ length },
					(_, i) => Math.floor((start + i) / 12) + "-" + String(((start + i) % 12) + 1).padStart(2, "0"),
				),
			);
	}
	const top = Math.max(...every.values());
	const time = ui.steps.find((s) => s.k === "time");
	const selected = time?.v.split("|") ?? [];
	const [a, b] = range.length ? range : selected;
	function choose(start: string, end: string, shift: boolean) {
		const all = [start, end, ...(shift ? selected : [])].sort();
		const first = all[0],
			last = all.at(-1)!,
			v = first + "|" + last;
		ui.steps = ui.steps.filter((s) => s !== time);
		go(
			time?.v === v
				? undefined
				: { k: "time", v, label: monthLabel(first) + (first === last ? "" : " to " + monthLabel(last)) },
		);
	}
	function bar(value = 0) {
		return { "--v": value / top } as React.CSSProperties;
	}
	const monthAt = (e: React.PointerEvent) =>
		document
			.elementFromPoint(e.clientX, e.currentTarget.getBoundingClientRect().bottom - 3)
			?.closest<HTMLElement>("[data-m]")?.dataset.m;
	return (
		<div
			id="months"
			role="group"
			aria-label="When they were saved"
			onPointerMove={(e) => {
				const m = monthAt(e);
				if (m && drag.current) set([drag.current, m].sort());
			}}
			onPointerCancel={() => {
				drag.current = "";
				set([]);
			}}
			onPointerUp={(e) => {
				const m = monthAt(e);
				if (drag.current && m) choose(drag.current, m, e.shiftKey);
				drag.current = "";
				set([]);
			}}
		>
			{span.map((m, i) => {
				const label = monthLabel(m) + ", " + num(here.get(m) ?? 0);
				return (
					<button
						key={m}
						data-m={m}
						title={label}
						aria-label={label}
						data-off={a && (m < a || m > b) ? "" : undefined}
						onPointerDown={(e) => {
							drag.current = m;
							e.currentTarget.setPointerCapture(e.pointerId);
						}}
						onClick={(e) => {
							if (!e.detail) choose(m, m, e.shiftKey);
						}}
					>
						<i style={bar(every.get(m)!)} />
						<b style={bar(here.get(m) ?? 0)} />
						{(!i || m.endsWith("-01")) && <span>{m.slice(0, 4)}</span>}
					</button>
				);
			})}
		</div>
	);
}
export function Foot() {
	return (
		<footer className="foot">
			<div className="by" role="group" aria-label="Lay out by">
				<span>Lay out by</span>
				{layouts.map((b) => (
					<button
						key={b}
						data-by={b}
						aria-pressed={ui.by === b}
						hidden={b === "set" && !marks.sets().length}
						onClick={() => setBy(b)}
					>
						{b[0].toUpperCase() + b.slice(1)}
					</button>
				))}
			</div>
			<div className="strip2">
				<Spectrum />
				<Timeline />
			</div>
			<Mine />
		</footer>
	);
}
