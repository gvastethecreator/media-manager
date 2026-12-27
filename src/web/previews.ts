import { lib, post, fileUrl } from "./data";
let running = false;
const tried = new Set<number>();
export async function previews() {
	if (
		running ||
		!lib.items.some(
			(it) => it.read && !it.err && !it.dur && (it.kind === "clip" || it.kind === "sound") && !tried.has(it.id),
		)
	)
		return;
	running = true;
	const worker = new Worker("/media.js", { type: "module" });
	try {
		for (const it of lib.items) {
			if (!it.read || it.err || it.dur || !["clip", "sound"].includes(it.kind) || tried.has(it.id)) continue;
			tried.add(it.id);
			const result = await new Promise<object>((resolve, reject) => {
				worker.onmessage = (e) => resolve(e.data);
				worker.onerror = reject;
				worker.postMessage({ id: it.id, url: new URL(fileUrl(it), location.href).href, kind: it.kind });
			});
			await post("/preview", result);
		}
	} finally {
		running = false;
		worker.terminate();
	}
}
