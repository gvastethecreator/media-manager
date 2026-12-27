import { useEffect, useState } from "react";
import { post } from "../data";
import { sheet, toast } from "../state";
export function Close() {
	return (
		<button className="x" onClick={() => sheet()} aria-label="Close">
			<svg viewBox="0 0 24 24">
				<path d="M5 5l14 14M19 5 5 19" />
			</svg>
		</button>
	);
}
export function OpenFolder() {
	const [at, go] = useState("");
	const [places, set] = useState<{ up: string | null; folders: { name: string; path: string }[]; err?: string }>({
		up: null,
		folders: [],
	});
	useEffect(() => {
		let active = true;
		fetch("/places?at=" + encodeURIComponent(at))
			.then((r) => r.json())
			.then((p) => {
				if (active) set(p);
			});
		return () => {
			active = false;
		};
	}, [at]);
	return (
		<>
			<header>
				<h2>Open a folder</h2>
				<Close />
			</header>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					const folder = String(new FormData(e.currentTarget).get("path")).trim().replace(/^"|"$/g, "");
					post("/open", { folder }).catch((e) => toast(e.message));
				}}
			>
				<div className="row">
					<input
						autoFocus
						key={at}
						name="path"
						id="path"
						defaultValue={at}
						placeholder="Paste a path"
						spellCheck={false}
						aria-label="Path"
						required
					/>
					<button className="main">Open</button>
				</div>
			</form>
			<div className="places">
				{places.up !== null && (
					<button onClick={() => go(places.up!)}>
						<svg viewBox="0 0 24 24">
							<path d="M12 19V5M6 11l6-6 6 6" />
						</svg>
						Up
					</button>
				)}
				{places.folders.map((f) => (
					<button key={f.path} onClick={() => go(f.path)}>
						<svg viewBox="0 0 24 24">
							<path d="M3 6h6l2 2.5h10V19H3z" />
						</svg>
						{f.name}
					</button>
				))}
				{places.err && <p>{places.err}</p>}
			</div>
			<p className="soft">It reads the folder and everything inside. Nothing is copied, moved or uploaded.</p>
		</>
	);
}
