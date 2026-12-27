import { useRef, useState } from "react";
import { Tile } from "../ui/Hover";
import { fileUrl, type Item } from "../data";
export default function Sound({ it }: { it: Item }) {
	const player = useRef<HTMLAudioElement>(null),
		[position, set] = useState(0);
	return (
		<>
			<Tile it={it} />
			<div
				style={{ position: "absolute", inset: 0, cursor: "pointer" }}
				onClick={(e) => {
					const r = e.currentTarget.getBoundingClientRect();
					if (it.dur) player.current!.currentTime = (it.dur * (e.clientX - r.left)) / r.width;
				}}
			>
				<div style={{ height: "100%", width: position + "%", background: "#fff2" }} />
			</div>
			<audio
				controls
				ref={player}
				src={fileUrl(it)}
				onTimeUpdate={(e) => set((100 * e.currentTarget.currentTime) / (e.currentTarget.duration || 1))}
			/>
		</>
	);
}
