import { lib, type Item, post } from "./data";
type Vote = "kept" | "out";
interface State {
	app: "media-manager";
	version: 1;
	marks: Record<string, { is: Vote; path: string }>;
	outPaths: string[];
	sets: Record<string, { note: string; files: string[] }>;
}
type Change = State | string;
export class Marks {
	data: State = { app: "media-manager", version: 1, marks: {}, outPaths: [], sets: {} };
	past: Change[] = [];
	next: Change[] = [];
	marked: Item[] = [];
	private paths = new Set<string>();
	private byPath = new Map<string, string>();
	private members = new Map<string, Set<string>>();
	private revision = 0;
	private warn = (_s: string) => {};
	pending = Promise.resolve();
	async load(warn: (s: string) => void) {
		this.warn = warn;
		const res = await (await fetch("/marks")).json();
		if (res.err || res.problem) warn(res.err || res.problem);
		this.past = res.history ?? [];
		if (res.data) this.data = res.data;
		this.revision = res.revision;
		this.index();
	}
	index() {
		const selected = Object.entries(this.data.marks);
		if (selected.length) {
			const live = new Map(lib.items.filter((i) => i.fp).map((it) => [it.fp, it]));
			const files = new Map(lib.items.map((it) => [it.path, it]));
			let changed = false;
			for (const [fp, m] of selected) {
				const it = live.get(fp) ?? files.get(m.path);
				if (!it?.fp) continue;
				if (fp !== it.fp) {
					delete this.data.marks[fp];
					this.data.marks[it.fp] = m;
					changed = true;
				}
				if (it.path !== m.path && !files.has(m.path)) {
					m.path = it.path;
					changed = true;
				}
			}
			if (changed) this.persist();
		}
		this.paths = new Set(this.data.outPaths);
		this.byPath = new Map(Object.entries(this.data.marks).map(([fp, m]) => [m.path, fp]));
		this.members = new Map(Object.entries(this.data.sets).map(([name, set]) => [name, new Set(set.files)]));
		this.marked = lib.items.filter((it) => !!this.verdict(it));
	}
	private key(it: Item) {
		return this.data.marks[it.fp] ? it.fp : this.byPath.get(it.path) || it.fp || "path:" + it.path;
	}
	verdict(it: Item) {
		return this.paths.has(it.path) ? "out" : this.data.marks[this.key(it)]?.is;
	}
	isKept = (it: Item) => this.verdict(it) === "kept";
	isOut = (it: Item) => this.verdict(it) === "out";
	kept = () => this.marked.filter(this.isKept);
	out = () => this.marked.filter(this.isOut);
	sets = () => Object.keys(this.data.sets);
	inSet = (name: string, it: Item) => !!this.members.get(name)?.has(it.fp);
	note = (name: string) => this.data.sets[name]?.note ?? "";
	private save() {
		this.index();
		this.persist();
	}
	private persist() {
		const data = structuredClone(this.data);
		this.pending = this.pending
			.then(async () => {
				const result = await post("/marks", { data, revision: this.revision });
				this.revision = result.revision;
				if (result.local) this.warn("This folder is read only. Your marks are saved on this computer.");
			})
			.catch((e) => this.warn(e.message));
	}
	change(f: (s: State) => void) {
		this.past.push(structuredClone(this.data));
		this.next = [];
		if (this.past.length > 200) this.past.shift();
		f(this.data);
		this.save();
	}
	toggle(it: Item, is: Vote) {
		const old = this.verdict(it);
		this.change((s) => {
			s.outPaths = s.outPaths.filter((p) => p !== it.path);
			delete s.marks[this.key(it)];
			if (is !== old) s.marks[it.fp || "path:" + it.path] = { is, path: it.path };
		});
	}
	set(name: string, list: Item[], note = this.note(name)) {
		this.change((s) => {
			const files = [
				...new Set([...(Object.hasOwn(s.sets, name) ? s.sets[name].files : []), ...list.map((i) => i.fp)]),
			];
			s.sets = { ...s.sets, [name]: { note, files } };
			for (const it of list) delete s.marks[this.key(it)];
		});
	}
	async history(redo: boolean) {
		const [from, to] = redo ? [this.next, this.past] : [this.past, this.next];
		const change = from.at(-1);
		if (!change) return;
		if (typeof change === "string") {
			try {
				await this.pending;
				await post(redo ? "/redo" : "/undo", { id: change });
				to.push(change);
				from.pop();
				this.warn(redo ? "Done again" : "Files restored");
			} catch (e) {
				this.warn((e as Error).message);
			}
			return;
		}
		to.push(structuredClone(this.data));
		from.pop();
		this.data = change;
		this.save();
	}
}
