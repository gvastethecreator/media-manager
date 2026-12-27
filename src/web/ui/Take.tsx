import { Transfers, Trash } from "./Transfers";
import { type Item } from "../data";
import { ui, sheet, num, marks, mark, go, toast, refresh } from "../state";
import { Close } from "./OpenFolder";
import { Tile } from "./Hover";
function Icon({ keep }: { keep: boolean }) {
	return (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path
				d={
					keep
						? "M18.6 6.6C15 2.6 7 3.2 4.6 8.600 2.300 14 6 20 12 20.200s9.600-5 8.400-10C19.400 6 15 4 11 4.600"
						: "M5 19 19 5"
				}
			/>
		</svg>
	);
}
export function Verdict({ it, quick = false }: { it: Item; quick?: boolean }) {
	const buttons = (
		<>
			<button data-do={quick ? "qkeep" : "keep"} aria-pressed={marks.isKept(it)} onClick={() => mark(it, "kept")}>
				{!quick && <Icon keep />}Keep{!quick && <kbd>K</kbd>}
			</button>
			<button data-do={quick ? "qout" : "putout"} aria-pressed={marks.isOut(it)} onClick={() => mark(it, "out")}>
				{!quick && <Icon keep={false} />}Out{!quick && <kbd>X</kbd>}
			</button>
		</>
	);
	return quick ? buttons : <div className="verdict">{buttons}</div>;
}
export function Mine() {
	const kept = marks.kept().length,
		out = marks.out().length;
	function filter(k: "kept" | "out", label: string) {
		const active = ui.steps.at(-1)?.k === k,
			n = k === "kept" ? kept : out;
		return (
			<button
				id={k}
				disabled={!n}
				aria-pressed={active}
				onClick={() => go(active ? undefined : { k, label, v: "" }, true)}
			>
				<Icon keep={k === "kept"} />
				{label} <b>{num(n)}</b>
			</button>
		);
	}
	return (
		<div className="mine">
			{filter("kept", "Kept")}
			{filter("out", "Out")}
			<button id="take" disabled={!kept && !out} className="main" onClick={() => sheet("take")}>
				Take
			</button>
		</div>
	);
}
export function Note() {
	const name = ui.steps.find((s) => s.k === "set")!.v;
	return (
		<>
			<header>
				<h2>{name}</h2>
				<Close />
			</header>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					marks.set(name, [], String(new FormData(e.currentTarget).get("note")));
					sheet();
				}}
			>
				<label htmlFor="text">What this set is about</label>
				<textarea
					autoFocus
					id="text"
					name="note"
					rows={12}
					placeholder="Who, where, what for"
					defaultValue={marks.note(name)}
				/>
				<div className="row end">
					<button className="main">Save</button>
				</div>
			</form>
		</>
	);
}
export function Take() {
	const kept = marks.kept();
	return (
		<>
			<header>
				<h2>
					{kept.length
						? "Take " + num(kept.length) + " kept file" + (kept.length === 1 ? "" : "s")
						: "Nothing kept yet"}
				</h2>
				<Close />
			</header>
			{kept.length > 0 && (
				<>
					<div id="strip">
						{kept.slice(0, 24).map((it) => (
							<Tile key={it.id} it={it} />
						))}
						{kept.length > 24 && <span>+{num(kept.length - 24)}</span>}
					</div>
					<Transfers list={kept} />
					<form
						onSubmit={(e) => {
							e.preventDefault();
							const name = String(new FormData(e.currentTarget).get("name")).trim();
							if (!name) return;
							if (kept.some((it) => !it.read)) return toast("Wait for these files to finish reading");
							marks.set(name, kept);
							sheet();
							ui.by = "set";
							ui.steps = [];
							ui.text = "";
							refresh();
							toast(name + " saved");
						}}
					>
						<label htmlFor="name">Or give them a name and keep them together</label>
						<div className="row">
							<input id="name" name="name" placeholder="Moth deck" autoComplete="off" list="sets" />
							<datalist id="sets">
								{marks.sets().map((n) => (
									<option key={n} value={n} />
								))}
							</datalist>
							<button>Save as a set</button>
						</div>
					</form>
				</>
			)}
			<Trash list={marks.out()} />
		</>
	);
}
