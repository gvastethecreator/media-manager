import { useLayoutEffect } from "react";
import { Hover, gestures } from "./Hover";
import { lib } from "../data";
import { wall, ui, marks, go, back, sheet, num } from "../state";
export function Table() {
	useLayoutEffect(() => {
		wall?.onFrame();
	}, [wall?.placed]);
	return (
		<main {...gestures} id="wall" tabIndex={0} aria-label="The table">
			<canvas id="gl" />
			<div id="mids" />
			<canvas id="ink" />
			<Hover />
			<p id="say" className="vh" aria-live="assertive">
				{wall?.focus && [wall.focus.name, ...wall.focus.phrases.slice(0, 3), marks.verdict(wall.focus)].join(", ")}
			</p>
			<div id="labels">
				{wall?.placed.blocks.map(
					(b, i) =>
						b.labelHeight > 0 && (
							<button
								data-b={i}
								className={b.labelHeight < 20 ? "compact" : undefined}
								onClick={() => b.group.step && go(b.group.step)}
								key={b.key}
								title={b.label + ", " + num(b.n)}
								data-still={b.group.step ? undefined : ""}
							>
								<b>{b.label}</b>
								<i>{num(b.n)}</i>
							</button>
						),
				)}
			</div>
			{lib.items.length > 0 && !ui.list.length && (
				<div id="none">
					<p>Nothing here has all of that.</p>
					<button onClick={back}>Take off the last one</button>
				</div>
			)}
			{ui.ready && !lib.items.length && (
				<div id="start">
					{lib.root ? (
						<p>Nothing in this folder can be shown.</p>
					) : (
						<>
							<h1>Everything you have, on one table.</h1>
							<p>
								Open a folder and see all of it at once. Say what you remember and the rest leaves. The fewer there are,
								the bigger they get.
							</p>
						</>
					)}
					<button className="main" onClick={() => sheet("open")}>
						{lib.root ? "Open another folder" : "Open a folder"}
					</button>
					<small>Nothing is copied, moved or uploaded.</small>
				</div>
			)}
		</main>
	);
}
