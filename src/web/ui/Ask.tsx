import { countCopies } from "../narrow";
import { lib } from "../data";
import { toast, home } from "../state";
function dedupe() {
	const extra = [...Map.groupBy(ui.list, (it) => it.fp).values()].flatMap((items) =>
		items
			.sort(
				(a, b) =>
					Number(a.dir.split("/").some((s) => s.startsWith("_"))) -
						Number(b.dir.split("/").some((s) => s.startsWith("_"))) || a.path.length - b.path.length,
			)
			.slice(1),
	);
	marks.change((data) => {
		data.outPaths = [...new Set([...data.outPaths, ...extra.map((i) => i.path)])];
	});
	home();
	toast(num(extra.length) + " extra copies out. Ctrl Z brings them back");
}
import { useLayoutEffect, useRef } from "react";
import { ui, marks, sheet, num, go, refresh, wall } from "../state";
export function Ask() {
	const set = ui.steps.find((s) => s.k === "set");
	const dup = ui.steps.some((s) => s.k === "copies");
	const extra = !ui.steps.length && !ui.text && !lib.left ? countCopies() : 0;
	const n = ui.list.length;
	const count = useRef<HTMLElement>(null);
	const current = useRef(0);
	useLayoutEffect(() => {
		const start = performance.now(),
			from = current.current;
		let id = 0;
		function tick() {
			const t = wall?.calm.matches || document.hidden ? 1 : Math.min(1, (performance.now() - start) / 420);
			current.current = Math.round(n + (from - n) * (1 - t) ** 3);
			count.current!.textContent = num(current.current);
			if (t < 1) id = requestAnimationFrame(tick);
		}
		tick();
		return () => cancelAnimationFrame(id);
	}, [n]);
	const kind = ui.list[0]?.kind;
	const noun = kind && ui.list.every((it) => it.kind === kind) ? (kind === "data" ? "data file" : kind) : "file";
	return (
		<div className="ask">
			<p className="count" aria-live="polite">
				<b id="n" ref={count} />
				<span id="noun">
					{noun}
					{n !== 1 ? "s" : ""}
				</span>
			</p>
			<label className="find">
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<circle cx="10.5" cy="10.5" r="6.5" />
					<path d="m20 20-4.8-4.8" />
				</svg>
				<input
					id="q"
					type="text"
					placeholder="Type what you remember"
					aria-label="Type what you remember"
					autoComplete="off"
					spellCheck={false}
					enterKeyHint="done"
					value={ui.text}
					onChange={(e) => {
						ui.text = e.target.value;
						refresh(380);
					}}
				/>
				<kbd>/</kbd>
			</label>
			<span id="words-label" hidden={!ui.suggestions.length && !dup}>
				Narrow by
			</span>
			<div id="words">
				{dup && (
					<button className="do" onClick={dedupe}>
						Keep one of each
					</button>
				)}
				{set && (
					<button className="note" onClick={() => sheet("note")}>
						{marks.note(set.v).slice(0, 60) || "Write about this set"}
					</button>
				)}
				{ui.suggestions.map((s) => (
					<button key={s.v} onClick={() => go({ k: "phrase", v: s.v, label: s.v })}>
						{s.v}
						<i>{num(s.n)}</i>
					</button>
				))}
				{extra > 0 && (
					<button onClick={() => go({ k: "copies", label: "Extra copies", v: "" })}>
						Extra copies<i>{num(extra)}</i>
					</button>
				)}
			</div>
		</div>
	);
}
