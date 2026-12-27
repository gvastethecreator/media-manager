import { lib, midUrl, post, type Item } from "../data";
import { marks, ui, size, num, toast, sheet, copy, pathOf } from "../state";

const total = (list: Item[]) => size(list.reduce((n, it) => n + it.size, 0));
async function transfer(job: "move" | "copy" | "bin", list: Item[], to?: string) {
	if (ui.busy) return;
	ui.busy = true;
	ui.render();
	try {
		await marks.pending;
		const { done, id, partial } = await post("/" + job, { ids: list.map((it) => it.id), to });
		if (id) {
			marks.past.push(id);
			marks.next = [];
		}
		sheet();
		if (partial) return toast(num(done) + " of " + num(list.length) + " files moved. Ctrl Z brings them back.");
		toast(
			num(done) +
				(done === 1 ? " file " : " files ") +
				(job === "copy"
					? "copied"
					: job === "move"
						? "moved. Ctrl Z brings them back"
						: "sent to the Recycle Bin. Ctrl Z brings them back"),
		);
	} catch (e) {
		toast((e as Error).message);
	} finally {
		ui.busy = false;
		ui.render();
	}
}
async function contact(list: Item[]) {
	const pics = list.filter((it) => it.kind === "picture" && !it.err);
	if (!pics.length) return toast("No pictures to save");
	try {
		const cols = Math.ceil(Math.sqrt(pics.length * 1.3)),
			rows = Math.ceil(pics.length / cols);
		const scale = Math.min(1, 15000 / (cols * 448), 15000 / (rows * 490), Math.sqrt(64e6 / (cols * rows * 448 * 490)));
		const canvas = document.createElement("canvas");
		canvas.width = (cols * 446 + 26) * scale;
		canvas.height = (rows * 490 + 26) * scale;
		const ctx = canvas.getContext("2d")!;
		ctx.scale(scale, scale);
		ctx.fillStyle = "#111";
		ctx.fillRect(0, 0, canvas.width / scale, canvas.height / scale);
		ctx.font = "500 19px Archivo, sans-serif";
		ctx.fillStyle = "#c9c9c9";
		for (const [i, it] of pics.entries()) {
			const x = (i % cols) * 446 + 26,
				y = Math.floor(i / cols) * 490 + 26;
			const image = new Image();
			image.src = midUrl(it);
			await image.decode();
			const k = 420 / Math.max(it.w, it.h);
			ctx.drawImage(image, x + 210 - (it.w * k) / 2, y + 210 - (it.h * k) / 2, it.w * k, it.h * k);
			ctx.fillText(it.name, x, y + 448, 420);
		}
		const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok));
		if (!blob) throw Error();
		const a = document.createElement("a");
		a.href = URL.createObjectURL(blob);
		a.download = "Contact sheet.png";
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 10000);
		toast("Contact sheet saved, " + num(pics.length) + " pictures");
	} catch {
		toast("Could not save the contact sheet");
	}
}
export function Transfers({ list }: { list: Item[] }) {
	return (
		<>
			<p className="soft">{total(list)} in all. Copy leaves the originals where they are. Move can be undone.</p>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					const job = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "move" ? "move" : "copy";
					void transfer(job, list, String(new FormData(e.currentTarget).get("to")).trim());
				}}
			>
				<label htmlFor="to">To a folder</label>
				<div className="row">
					<input id="to" name="to" defaultValue={lib.root.replace(/[^\\/]*$/, "picked")} spellCheck={false} required />
					<button disabled={ui.busy} className="main">
						Copy
					</button>
					<button disabled={ui.busy} value="move">
						Move
					</button>
				</div>
			</form>
			<div className="ways">
				<button onClick={() => contact(list)}>
					Contact sheet<small>One PNG with every picture and its name</small>
				</button>
				<button onClick={() => copy(list.map(pathOf).join("\n"), "Paths copied")}>
					List of paths<small>To paste in another program</small>
				</button>
			</div>
		</>
	);
}
export function Trash({ list }: { list: Item[] }) {
	if (!list.length) return null;
	return (
		<section className="bin">
			<p>
				<b>
					{num(list.length)} {list.length === 1 ? "file" : "files"} out
				</b>
				, {total(list)}. They are still in their folders.
			</p>
			<button disabled={ui.busy} onClick={() => transfer("bin", list)}>
				Send to the Recycle Bin
			</button>
		</section>
	);
}
