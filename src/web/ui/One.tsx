import { lazy, Suspense } from "react";
const Model = lazy(() => import("../viewers/model"));
const PDF = lazy(() => import("../viewers/pdf"));
const Sound = lazy(() => import("../viewers/sound"));
const Code = lazy(() => import("../viewers/code"));
import { Verdict } from "./Take";
import { marks } from "../state";
import { useLayoutEffect, useRef } from "react";
import { fileUrl, lib, post, type Item } from "../data";
import { origin, ui, wall, copy, close, turn, go, related, size, pathOf, num, toast } from "../state";
import { Tile } from "./Hover";
export function One({ it }: { it: Item }) {
	const holder = useRef<HTMLDivElement>(null);
	const items = wall.placed.items;
	const count = lib.items.filter((i) => i.run === it.run).length;
	useLayoutEffect(() => {
		const el = holder.current!,
			stage = el.parentElement!;
		const fit = () => {
			const pad = innerWidth < 720 ? 0 : 56,
				extra = it.kind === "sound" ? 58 : 0;
			const k = Math.min(
				(stage.clientWidth - pad) / it.w,
				(stage.clientHeight - pad - extra) / it.h,
				it.kind === "picture" ? 2.2 : Infinity,
			);
			Object.assign(el.style, {
				width: it.w * k + "px",
				height: it.h * k + "px",
				left: (stage.clientWidth - it.w * k) / 2 + "px",
				top: (stage.clientHeight - extra - it.h * k) / 2 + "px",
			});
		};
		fit();
		const observer = new ResizeObserver(fit);
		observer.observe(stage);
		const dir = ui.direction;
		if (!wall.calm.matches)
			el.animate(
				[
					{ transform: dir ? "translateX(" + dir * 34 + "px)" : origin(it, el), opacity: dir ? 0.2 : 1 },
					{ transform: "none", opacity: 1 },
				],
				{ duration: dir ? 170 : 340, easing: "cubic-bezier(.2,.8,.2,1)" },
			);
		document.getElementById("facts")!.focus({ preventScroll: true });
		let z = 1,
			x = 0,
			y = 0;
		function paint() {
			el.style.transform = "translate(" + x + "px," + y + "px) scale(" + z + ")";
		}
		stage.onwheel = (e) => {
			if (it.kind !== "picture") return;
			e.preventDefault();
			const r = el.getBoundingClientRect(),
				next = Math.min(20, Math.max(1, z * Math.exp(-e.deltaY * 0.0022)));
			x += (e.clientX - r.left) * (1 - next / z);
			y += (e.clientY - r.top) * (1 - next / z);
			z = next;
			if (z === 1) x = y = 0;
			paint();
		};
		el.onpointerdown = (e) => {
			if (z > 1) el.setPointerCapture(e.pointerId);
		};
		el.onpointermove = (e) => {
			if (el.hasPointerCapture(e.pointerId)) {
				x += e.movementX;
				y += e.movementY;
				paint();
			}
		};
		return () => observer.disconnect();
	}, [it]);
	const facts = [
		["Model", it.model],
		["Seed", it.seed],
		["Size", it.lab ? it.w + " × " + it.h : ""],
		["Length", it.dur ? it.dur.toFixed(1) + " s" : ""],
		["File", it.name.split(".").pop()!.toUpperCase() + ", " + size(it.size)],
		["Saved", new Date(it.mtime).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })],
	];
	return (
		<section data-v={marks.verdict(it)} id="one" aria-label="One file">
			<div id="stage">
				<div id="hold" ref={holder}>
					<Suspense fallback={<span>{it.name}</span>}>
						{it.err ? (
							<Tile it={it} />
						) : it.kind === "model" ? (
							<Model it={it} />
						) : it.kind === "clip" ? (
							<video src={fileUrl(it)} loop controls playsInline muted autoPlay={!wall.calm.matches} />
						) : it.kind === "sound" ? (
							<Sound it={it} />
						) : it.name.toLowerCase().endsWith(".pdf") ? (
							<PDF it={it} />
						) : it.kind === "note" || it.kind === "data" ? (
							<Code it={it} />
						) : (
							<img
								draggable={false}
								src={fileUrl(it)}
								alt={it.prompt || it.name}
								onLoad={(e) => (e.currentTarget.className = "in")}
							/>
						)}
					</Suspense>
				</div>
			</div>
			<aside id="facts" tabIndex={-1}>
				<h2>{it.name.replace(/\.\w+$/, "")}</h2>
				<p className="where">
					<button onClick={() => go({ k: "dir", v: it.dir, label: it.dir || "This folder" }, true)}>
						{it.dir || "This folder"}
					</button>
				</p>
				<Verdict it={it} />
				<div className="next">
					{count > 1 && (
						<button onClick={() => related("run")}>
							Same run<i>{num(count)}</i>
							<kbd>R</kbd>
						</button>
					)}
					{it.lab && (
						<button onClick={() => related("like")}>
							Looks like this<kbd>L</kbd>
						</button>
					)}
				</div>
				{it.prompt && (
					<section>
						<h3>
							Prompt<button onClick={() => copy(it.prompt, "Prompt copied")}>Copy</button>
						</h3>
						<p className="prompt">
							{it.phrases.map((v, i) => (
								<span key={i}>
									{i ? ", " : ""}
									<button onClick={() => go({ k: "phrase", v, label: v })}>{v}</button>
								</span>
							))}
						</p>
					</section>
				)}
				<dl>
					{facts.map(([k, v]) =>
						v ? (
							<div key={k}>
								<dt>{k}</dt>
								<dd>{v}</dd>
							</div>
						) : null,
					)}
				</dl>
				<div className="foot2">
					<button onClick={() => post("/reveal", { id: it.id }).catch((e) => toast(e.message))}>
						Show in Explorer
					</button>
					<button onClick={() => copy(pathOf(it), "Path copied")}>Copy path</button>
				</div>
			</aside>
			<div className="bar">
				<button
					className="ic"
					aria-label="Back to the table"
					title="Back to the table (Esc)"
					onClick={() => close(true)}
				>
					<svg viewBox="0 0 24 24">
						<path d="M5 5l14 14M19 5 5 19" />
					</svg>
				</button>
				<span>
					{num(items.indexOf(it) + 1)} of {num(items.length)}
				</span>
				{[-1, 1].map((d) => (
					<button className="ic" key={d} aria-label={d < 0 ? "Previous" : "Next"} onClick={() => turn(d)}>
						<svg viewBox="0 0 24 24">
							<path d={d < 0 ? "m15 4-8 8 8 8" : "m9 4 8 8-8 8"} />
						</svg>
					</button>
				))}
			</div>
		</section>
	);
}
