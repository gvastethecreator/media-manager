import { lib } from "../data";
import { marks, historyStep, home, sheet, num, ui, refresh, go } from "../state";
export function Top() {
	const n = lib.items.length,
		bad = lib.left ? 0 : lib.items.filter((i) => i.err).length;
	return (
		<header className="top">
			<button className="brand" onClick={home} title="Everything back on the table">
				<svg viewBox="0 0 22 18" aria-hidden="true">
					<path
						className="s"
						d="M0 0h3v3.500H0zM0 4.800h3v3.500H0zM0 9.600h3v3.500H0zM0 14.400h3V18H0zM4.500 0h5v8.300h-5zM4.500 9.600h5V18h-5z"
					/>
					<path className="y" d="M11 0h11v18H11z" />
				</svg>
				<span>Media Manager</span>
			</button>
			<button id="folder" onClick={() => sheet("open")} title={lib.root || "Open a folder"}>
				<b>{lib.root.split(/[\\/]/).filter(Boolean).pop() || lib.root || "Open a folder"}</b>
			</button>
			<nav id="trail" aria-label="What stays on the table">
				{ui.steps.map((s, i) => (
					<button
						key={i}
						title={"Take off " + s.label}
						onClick={() => {
							ui.steps.splice(i, 1);
							refresh();
						}}
					>
						<span>
							{s.k === "color" && <i className="sw" data-c={s.v} />}
							{s.label}
						</span>
						<svg viewBox="0 0 24 24">
							<path d="M5 5l14 14M19 5 5 19" />
						</svg>
					</button>
				))}
			</nav>
			<div className="grow" />
			<div
				id="status"
				role="status"
				data-busy={lib.left ? "" : undefined}
				style={{ "--p": n ? 1 - lib.left / n : 0 } as React.CSSProperties}
			>
				{bad ? (
					<button onClick={() => go({ k: "bad", v: "", label: "Can’t be opened" }, true)}>
						{num(bad)} can’t be opened
					</button>
				) : (
					<span>{lib.left ? "Reading " + num(n - lib.left) + " of " + num(n) : n ? "All read" : ""}</span>
				)}
			</div>
			<button
				className="ic"
				id="undo"
				aria-label="Undo"
				title="Undo (Ctrl Z)"
				disabled={!marks.past.length}
				onClick={() => historyStep()}
			>
				<svg viewBox="0 0 24 24">
					<path d="M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-4" />
				</svg>
			</button>
			<button
				className="ic"
				id="redo"
				aria-label="Redo"
				title="Redo (Ctrl Shift Z)"
				disabled={!marks.next.length}
				onClick={() => historyStep(true)}
			>
				<svg viewBox="0 0 24 24">
					<path d="m15 5 5 5-5 5M20 10H10a5 5 0 0 0 0 10h4" />
				</svg>
			</button>
			<button className="ic" data-do="help" onClick={() => sheet("keys")} aria-label="Keys" title="Keys (?)">
				<svg viewBox="0 0 24 24">
					<path d="M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M18 10h.01M8 14.500h8" />
				</svg>
			</button>
		</header>
	);
}
