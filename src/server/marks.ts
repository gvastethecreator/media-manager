import { existsSync, readFileSync, writeFileSync, statSync, renameSync, unlinkSync, lstatSync } from "node:fs";
import { join } from "node:path";

function valid(v: any) {
	return (
		v?.app === "media-manager" &&
		v.version === 1 &&
		v.marks &&
		v.sets &&
		Array.isArray(v.outPaths) &&
		v.outPaths.every((s: unknown) => typeof s === "string") &&
		Object.values(v.marks).every((m: any) => ["kept", "out"].includes(m?.is) && typeof m.path === "string") &&
		Object.values(v.sets).every((m: any) => typeof m.note === "string" && Array.isArray(m.files))
	);
}
function atomic(path: string, text: string) {
	const tmp = path + "." + crypto.randomUUID() + ".new";
	writeFileSync(tmp, text, { flag: "wx", flush: true });
	try {
		renameSync(tmp, path);
	} catch (e) {
		unlinkSync(tmp);
		throw e;
	}
}
export class MarkFile {
	primary: string;
	local: string;
	revision = 0;
	constructor(root: string, dir: string) {
		this.primary = join(root, "media-manager.json");
		this.local = join(dir, "media-manager.json");
	}
	private current() {
		return [this.primary, this.local]
			.filter((p) => existsSync(p) && !lstatSync(p).isSymbolicLink())
			.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
	}
	read() {
		const file = this.current();
		if (!file) return { revision: 0 };
		try {
			const data = JSON.parse(readFileSync(file, "utf8"));
			if (valid(data)) return { data, revision: (this.revision = statSync(file).mtimeMs), local: file === this.local };
		} catch {}
		return { err: "Cannot read media-manager.json. Your existing file is untouched." };
	}
	write({ data, revision }: Record<string, any>) {
		const current = this.read();
		if (current.err || current.revision !== revision || !valid(data)) throw Error();
		const text = JSON.stringify(data, null, 2);
		const save = (path: string) => {
			if (existsSync(path)) {
				const st = lstatSync(path);
				if (st.isSymbolicLink() || !valid(JSON.parse(readFileSync(path, "utf8")))) throw Error();
				if (st.mtime.toDateString() !== new Date().toDateString()) atomic(path + ".bak", readFileSync(path, "utf8"));
			}
			atomic(path, text);
			return { revision: (this.revision = statSync(path).mtimeMs), local: path === this.local };
		};
		try {
			return save(this.primary);
		} catch {
			return save(this.local);
		}
	}
}
