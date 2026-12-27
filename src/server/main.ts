import { fileURLToPath } from "node:url";
import { launch } from "./routes";
import { join, basename } from "node:path";
export async function bundle() {
	const web = join(import.meta.dir, "../web");
	const result = await Bun.build({
		entrypoints: [join(web, "main.tsx"), join(web, "media.ts")],
		target: "browser",
		splitting: true,
		minify: true,
		define: { "process.env.NODE_ENV": '"production"' },
	});
	if (!result.success) throw new AggregateError(result.logs);
	const assets = new Map<string, Blob>();
	for (const out of result.outputs) assets.set("/" + basename(out.path), out);
	for (const f of ["index.html", "style.css"]) assets.set("/" + f, Bun.file(join(web, f)));
	assets.set(
		"/archivo.woff2",
		Bun.file(fileURLToPath(import.meta.resolve("@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2"))),
	);
	assets.set("/pdf.worker.js", Bun.file(fileURLToPath(import.meta.resolve("pdfjs-dist/build/pdf.worker.min.mjs"))));
	return assets;
}
if (import.meta.main) await launch(await bundle());
