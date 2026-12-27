import { bundle } from "./server/main";
import { join } from "node:path";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";

const input = await bundle();
const dir = join(import.meta.dir, "../dist");
mkdirSync(dir, { recursive: true });
const tmp = mkdtempSync(join(dir, "bundle-"));
try {
	const entry = join(tmp, "entry.ts");
	const assets: string[] = [],
		imports: string[] = [];
	for (const [name, file] of input) {
		const id = "asset" + assets.length;
		await Bun.write(join(tmp, name), file);
		imports.push("import " + id + " from '." + name + "' with { type: 'file' }");
		assets.push("['" + name + "',Bun.file(" + id + ",{type:" + JSON.stringify(file.type) + "})]");
	}
	await Bun.write(
		entry,
		"import { launch } from '../../src/server/routes'\n" +
			imports.join("\n") +
			"\nawait launch(new Map([" +
			assets.join(",") +
			"]))",
	);
	const filename = process.platform === "win32" ? "media-manager.exe" : "media-manager";
	const result = await Bun.build({
		entrypoints: [entry],
		compile: { execArgv: ["--smol"], outfile: join(dir, filename) },
		minify: true,
		target: "bun",
	});
	if (!result.success) throw new AggregateError(result.logs);
	console.log("Built " + filename);
} finally {
	rmSync(tmp, { recursive: true });
}
