import { Close } from "./OpenFolder";
declare const __APP_VERSION__: string;
export function Keys() {
	const keys = [
		["/", "Type what you remember"],
		["Arrows", "Move"],
		["Enter", "Open"],
		["Esc", "One step back"],
		["K", "Keep"],
		["X", "Out"],
		["R", "Same run"],
		["L", "Looks like this"],
		["1 to 6", "Lay out by folder, run, time, color, kind, set"],
		["Wheel, + and −", "Get closer or farther"],
		["0", "See everything"],
		["Ctrl Z", "Undo"],
		["Ctrl Shift Z", "Redo"],
		["T", "Take"],
	];
	return (
		<>
			<header>
				<h2>Keys</h2>
				<Close />
			</header>
			<dl className="keys">
				{keys.map(([k, v]) => (
					<div key={k}>
						<dt>
							<kbd>{k}</kbd>
						</dt>
						<dd>{v}</dd>
					</div>
				))}
			</dl>
			<p className="soft">
				Your marks are saved as you make them. Only Take can move files or send them to the Recycle Bin.
			</p>
			<p className="soft about">
				Media Manager {__APP_VERSION__} · MIT License ·{" "}
				<a href="/THIRD_PARTY_NOTICES.txt" target="_blank" rel="noopener">
					Third-party notices
				</a>
			</p>
		</>
	);
}
