import { useEffect, useState } from "react";
import { fileUrl, type Item } from "../data";
export default function Code({ it }: { it: Item }) {
	const [code, set] = useState("");
	useEffect(() => {
		if (!/\.(txt|md|json|rtf)$/i.test(it.name)) return set("This document has no preview.");
		const abort = new AbortController();
		fetch(fileUrl(it), { signal: abort.signal })
			.then((r) => r.text())
			.then((t) => set(it.kind === "data" ? JSON.stringify(JSON.parse(t), null, 2) : t))
			.catch(() => set("Cannot read this file"));
		return () => abort.abort();
	}, [it]);
	return (
		<pre tabIndex={0}>
			{code
				.split(/("(?:[^"\\]|\\.)*":?|^#+ .+$)/gm)
				.map((s, i) =>
					i % 2 ? s.endsWith(":") || s.startsWith("#") ? <strong key={i}>{s}</strong> : <em key={i}>{s}</em> : s,
				)}
		</pre>
	);
}
