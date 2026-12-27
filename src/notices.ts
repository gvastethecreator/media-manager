import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
export const NOTICES_PATH = join(ROOT, "THIRD_PARTY_NOTICES.txt");

interface PkgMeta {
	name: string;
	version: string;
	license: string;
	homepage?: string;
	repository?: string | { url?: string };
}

const EXPECTED_BUNDLED = new Set(["mediabunny", "pdfjs-dist", "react", "react-dom", "scheduler", "three"]);
const EXPECTED_PDFJS_EXTERNAL = [
	"external/brotli/decode.js",
	"external/jbig2/jbig2.js",
	"external/openjpeg/openjpeg.js",
	"external/qcms/qcms.js",
	"external/qcms/qcms_utils.js",
];

// pdfjs-dist compiles external/brotli/decode.js into build/pdf.worker.min.mjs
// without shipping external/brotli/LICENSE_BROTLI in the npm package.
// https://github.com/mozilla/pdf.js/blob/0a4153349/external/brotli/LICENSE_BROTLI
const PDFJS_BROTLI_LICENSE = `Copyright (c) 2009, 2010, 2013-2016 by the Brotli Authors.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.  IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.`;

const lf = (text: string) =>
	text
		.replace(/\r\n?/g, "\n")
		.replace(/[ \t]+$/gm, "")
		.trim();

const readPkg = (name: string) => {
	const dir = join(ROOT, "node_modules", name);
	const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as PkgMeta;
	const license = lf(readFileSync(join(dir, "LICENSE"), "utf8"));
	return { dir, pkg, license };
};

const repoUrl = (pkg: PkgMeta) => {
	const raw = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
	return raw ? raw.replace(/^git\+/, "").replace(/\.git$/, "") : (pkg.homepage ?? "");
};

const rule = "=".repeat(78);
const sub = "-".repeat(78);

function section(title: string, lines: string[], licenseText?: string) {
	const out = [rule, title, rule, ...lines];
	if (licenseText) out.push("", sub, licenseText);
	return out.join("\n");
}

export function extractBundledPackages(meta: { inputs: Record<string, unknown> } | undefined) {
	if (!meta) throw new Error("Missing bundle metadata for third-party notices");
	const found = new Set<string>();
	for (const input of Object.keys(meta.inputs)) {
		const normalized = input.replaceAll("\\", "/");
		const match = normalized.match(/(?:^|.*\/)node_modules\/(@[^/]+\/[^/]+|[^/]+)\//);
		if (match) found.add(match[1]!);
	}
	return [...found].sort();
}

function pdfCredits(dir: string) {
	const credits = new Set<string>();
	const external: string[] = [];
	for (const file of ["pdf", "pdf.worker"]) {
		const map = JSON.parse(readFileSync(join(dir, "build", file + ".mjs.map"), "utf8")) as {
			sources: string[];
			sourcesContent: string[];
		};
		for (const source of map.sources) {
			const name = source.match(/(external\/.+)$/)?.[1];
			if (name) external.push(name);
		}
		for (const code of map.sourcesContent) {
			for (const match of code.matchAll(/\/\* (Copyright [^\n*]+)/g)) credits.add(match[1]!.trim());
		}
	}
	if (external.sort().join("\n") !== EXPECTED_PDFJS_EXTERNAL.join("\n"))
		throw new Error("Review external PDF.js modules and their licenses");
	return [...credits].sort().join("\n");
}

export function generateNotices(bundledPackages: string[]): string {
	const unexpected = bundledPackages.filter((name) => !EXPECTED_BUNDLED.has(name));
	const missing = [...EXPECTED_BUNDLED].filter((name) => !bundledPackages.includes(name));
	if (unexpected.length || missing.length) {
		throw new Error(
			`Bundled package mismatch for THIRD_PARTY_NOTICES.txt.` +
				(unexpected.length ? ` Unexpected: ${unexpected.join(", ")}.` : "") +
				(missing.length ? ` Missing: ${missing.join(", ")}.` : ""),
		);
	}

	const appPkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as PkgMeta;
	const react = readPkg("react");
	const reactDom = readPkg("react-dom");
	const scheduler = readPkg("scheduler");
	const three = readPkg("three");
	const pdfjs = readPkg("pdfjs-dist");
	const mediabunny = readPkg("mediabunny");
	const archivo = readPkg("@fontsource-variable/archivo");

	if (react.license !== reactDom.license || react.license !== scheduler.license)
		throw new Error("Review separate React and scheduler licenses");
	if (mediabunny.pkg.version !== "1.66.8" || pdfjs.pkg.version !== "6.5.438" || Bun.version !== "1.5.0")
		throw new Error("Review the pinned sources in src/notices.ts for this release");
	const bunNotices = lf(readFileSync(join(ROOT, "licenses", "bun-1.5.0.txt"), "utf8"));
	const readPdfjsWasmLicense = (name: string) => lf(readFileSync(join(pdfjs.dir, "wasm", name), "utf8"));
	const parts = [
		[
			`Media Manager ${appPkg.version} — Third-Party Software Notices`,
			"",
			"Media Manager itself is licensed under the MIT License (see LICENSE).",
			"The application bundles React, React DOM, scheduler, three, PDF.js,",
			"mediabunny and Archivo. Bun's runtime inventory and license texts follow.",
			"Generated from the bundle graph and license files by src/notices.ts.",
		].join("\n"),
		section(
			`1. React ${react.pkg.version}, React DOM ${reactDom.pkg.version}, and scheduler ${scheduler.pkg.version}`,
			[
				`Packages: react@${react.pkg.version}, react-dom@${reactDom.pkg.version}, scheduler@${scheduler.pkg.version} (transitive dependency of react-dom)`,
				"License: MIT",
				`Source: ${repoUrl(react.pkg)}`,
			],
			react.license,
		),

		section(
			`2. three ${three.pkg.version}`,
			[
				`Package: three@${three.pkg.version} (core + GLTFLoader, OBJLoader, STLLoader, BufferGeometryUtils, SkeletonUtils)`,
				`License: ${three.pkg.license}`,
				`Source: ${repoUrl(three.pkg)}`,
			],
			three.license,
		),

		section(
			`3. pdfjs-dist ${pdfjs.pkg.version} (Mozilla PDF.js)`,
			[
				`Package: pdfjs-dist@${pdfjs.pkg.version}`,
				`License: ${pdfjs.pkg.license} (core library and worker), plus embedded external JS modules below.`,
				"Source: https://github.com/mozilla/pdf.js/tree/0a4153349",
				"Included: build/pdf.mjs (bundled and minified), build/pdf.worker.min.mjs (unchanged).",
				"Not bundled: cmaps/, iccs/, standard_fonts/, wasm/*.wasm, QuickJS, and optional @napi-rs/canvas.",
				"External JS modules compiled into build/pdf.worker.min.mjs (verified from build/pdf.worker.mjs.map):",
				"  - external/brotli/decode.js (MIT — Brotli Authors)",
				"  - external/qcms/qcms.js, external/qcms/qcms_utils.js (MIT — Mozilla / Marti Maria)",
				"  - external/jbig2/jbig2.js (Apache-2.0 — Mozilla Foundation; BSD-3-Clause / Apache-2.0 — PDFium Authors)",
				"  - external/openjpeg/openjpeg.js (BSD-2-Clause — Mozilla Foundation; OpenJPEG BSD-2-Clause — UCL et al.)",
			],
			[
				"--- pdfjs-dist (Apache License 2.0) ---\n" + pdfCredits(pdfjs.dir) + "\n\n" + pdfjs.license,
				"--- pdfjs-dist external/brotli/decode.js (MIT) ---\n" + PDFJS_BROTLI_LICENSE,
				"--- pdfjs-dist external/qcms (MIT) ---\n" +
					readPdfjsWasmLicense("LICENSE_QCMS") +
					"\n\n" +
					readPdfjsWasmLicense("LICENSE_PDFJS_QCMS"),
				"--- pdfjs-dist external/jbig2 (Apache-2.0 / BSD-3-Clause) ---\n" +
					readPdfjsWasmLicense("LICENSE_PDFJS_JBIG2") +
					"\n\n" +
					readPdfjsWasmLicense("LICENSE_JBIG2"),
				"--- pdfjs-dist external/openjpeg (BSD-2-Clause) ---\n" +
					readPdfjsWasmLicense("LICENSE_PDFJS_OPENJPEG") +
					"\n\n" +
					readPdfjsWasmLicense("LICENSE_OPENJPEG"),
			].join("\n\n"),
		),

		section(
			`4. mediabunny ${mediabunny.pkg.version}`,
			[
				`Package: mediabunny@${mediabunny.pkg.version} (bundled unmodified in the media preview worker)`,
				`License: ${mediabunny.pkg.license}`,
				"Copyright (c) 2026-present, Vanilagy and contributors",
				"Source Code Form availability (MPL-2.0 Section 3.2(a)):",
				"  - https://github.com/Vanilagy/mediabunny/tree/4a470008c6ec73c0ae614d7446e84374f78770ac",
				`  - npm package (includes full src/): https://registry.npmjs.org/mediabunny/-/mediabunny-${mediabunny.pkg.version}.tgz`,
				"Media Manager does not modify mediabunny.",
			],
			mediabunny.license,
		),

		section(
			`5. Archivo Variable Font (@fontsource-variable/archivo ${archivo.pkg.version})`,
			[
				`Package: @fontsource-variable/archivo@${archivo.pkg.version} (bundled file: files/archivo-latin-wdth-normal.woff2)`,
				`License: ${archivo.pkg.license}`,
				"Font upstream: https://github.com/Omnibus-Type/Archivo",
				`Fontsource package: ${repoUrl(archivo.pkg)}`,
			],
			archivo.license,
		),
		section(
			`6. Bun ${Bun.version} (standalone runtime)`,
			[
				"Runtime: MIT. JavaScriptCore and WebCore: LGPL 2. TinyCC: LGPL 2.1.",
				"See the license texts and additional components below.",
				"Source and build instructions:",
				"https://github.com/oven-sh/bun/tree/9749a871ac9f4fec0bc51eea60116890314e5e37",
				"https://github.com/oven-sh/WebKit/tree/98ba5155977261a0fdb17431816ab17b7fff031b",
				"https://github.com/oven-sh/tinycc/tree/05f0fafaa3be31e31d7b4b5c17dc60f62c991171",
				"https://github.com/gvastethecreator/media-manager/tree/v" + appPkg.version,
				"To relink, rebuild Bun with your modified libraries using its build scripts.",
				"Run bun install --frozen-lockfile and bun run build with that Bun on PATH.",
				"Bun also credits SQLite (public domain on Windows and Linux), HdrHistogram_c,",
				"Lightning CSS and Servo in https://bun.com/docs/project/license.",
				"This software is based in part on the work of the Independent JPEG Group.",
			],
			bunNotices,
		),
	];

	return parts.join("\n\n") + "\n";
}
