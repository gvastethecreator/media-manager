import { ALL_FORMATS, AudioSampleSink, CanvasSink, Input, UrlSource } from "mediabunny";
self.onmessage = async ({ data: { id, url, kind } }) => {
	const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS });
	try {
		const duration = await input.computeDuration();
		if (kind === "clip") {
			const track = await input.getPrimaryVideoTrack();
			if (!track) throw Error();
			const w = await track.getDisplayWidth(),
				h = await track.getDisplayHeight();
			const sink = new CanvasSink(track, { width: 184 });
			const image = await sink.getCanvas(await track.getFirstTimestamp());
			if (!image) throw Error();
			const blob = await (image.canvas as OffscreenCanvas).convertToBlob({ type: "image/webp" });
			postMessage({ id, w, h, duration, frame: (await blob.bytes()).toBase64() });
		} else {
			const track = await input.getPrimaryAudioTrack();
			if (!track) throw Error();
			const peaks = new Uint8Array(72);
			for await (const sample of new AudioSampleSink(track).samples()) {
				const pcm = new Float32Array(sample.numberOfFrames);
				sample.copyTo(pcm, { planeIndex: 0, format: "f32-planar" });
				for (let i = 0; i < pcm.length; i += 4) {
					const k = Math.min(71, Math.floor(((sample.timestamp + i / sample.sampleRate) * 72) / duration));
					peaks[k] = Math.max(peaks[k], Math.min(99, Math.round(Math.abs(pcm[i]) * 99)));
				}
				sample.close();
			}
			postMessage({ id, duration, peaks: peaks.join(" ") });
		}
	} catch {
		postMessage({ id, failed: true });
	} finally {
		input.dispose();
	}
};
