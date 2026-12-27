import { useEffect, useState, useRef } from "react";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import { fileUrl, type Item } from "../data";
GlobalWorkerOptions.workerSrc = "/pdf.worker.js";
let queue = Promise.resolve();
export function preview(
	url: string,
	canvas: OffscreenCanvas | HTMLCanvasElement,
	page = 1,
	count?: (n: number) => void,
) {
	const render = queue.then(async () => {
		const task = getDocument({ url, useWorkerFetch: false });
		try {
			const pdf = await task.promise;
			count?.(pdf.numPages);
			const sheet = await pdf.getPage(page);
			const viewport = sheet.getViewport({ scale: canvas.width / sheet.getViewport({ scale: 1 }).width });
			canvas.height = Math.ceil(viewport.height);
			await sheet.render({ canvas: canvas as HTMLCanvasElement, viewport }).promise;
		} finally {
			await task.destroy();
		}
	});
	queue = render.catch(() => {});
	return render;
}
export default function PDF({ it }: { it: Item }) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const [page, set] = useState(1),
		[count, total] = useState(1),
		[failed, fail] = useState(false);
	useEffect(() => {
		preview(fileUrl(it), canvas.current!, page, total).catch(() => fail(true));
	}, [page, it]);
	if (failed) return <p>Cannot open this PDF</p>;
	return (
		<>
			<canvas ref={canvas} width="1152" />
			{count > 1 && (
				<div className="pages">
					<button disabled={page === 1} onClick={() => set(page - 1)}>
						Previous
					</button>
					{page}/{count}
					<button disabled={page === count} onClick={() => set(page + 1)}>
						Next
					</button>
				</div>
			)}
		</>
	);
}
