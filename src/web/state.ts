import { previews } from "./previews";
import { findRuns, lib, load, connect, type Item } from "./data";
import { apply, group, splits, type Step, type By } from "./narrow";
import { place } from "./layout";
import { Wall } from "./wall";
import { Marks } from "./marks";
export const num = (n: number) => n.toLocaleString("en-US");
export const marks = new Marks();
export let wall: Wall;
export const ui = {
	render: () => {},
	one: null as Item | null,
	direction: 0,
	busy: false,
	sheet: "",
	steps: [] as Step[],
	list: [] as Item[],
	by: "folder" as By,
	suggestions: [] as { v: string; n: number }[],
	text: "",
	message: "",
	ready: false,
};
let timer = 0;
export function toast(message: string) {
	ui.message = message;
	ui.render();
	clearTimeout(timer);
	timer = window.setTimeout(() => {
		ui.message = "";
		ui.render();
	}, 2600);
}
export function sheet(name = "") {
	ui.sheet = name;
	ui.render();
	requestAnimationFrame(() => {
		const node = document.getElementById("sheet");
		if (!node) document.getElementById("wall")!.focus();
		else (node.querySelector<HTMLElement>("input,textarea") ?? node.querySelector("button"))?.focus();
	});
}
export function home() {
	close();
	ui.steps = [];
	ui.text = "";
	ui.by = "folder";
	refresh();
}

function typed(): Step {
	return {
		k: "word",
		label: ui.text.trim(),
		v: ui.text
			.toLowerCase()
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g, "")
			.replace(/[^a-z0-9]+/g, " ")
			.trim(),
	};
}
export function go(step?: Step, only = false) {
	close();
	if (step?.k === "set") ui.by = "folder";
	if (only) {
		ui.steps = [];
		ui.text = "";
	}
	if (ui.text.trim()) ui.steps.push(typed());
	ui.text = "";
	if (step && !ui.steps.some((s) => s.k === step.k && s.v === step.v)) ui.steps.push(step);
	refresh();
}
export function back() {
	if (ui.sheet) return sheet();
	if (ui.one) return close(true);
	if (ui.text) ui.text = "";
	else if (wall.target.z > 1.01) return wall.fit();
	else ui.steps.pop();
	refresh();
}
export const layouts: By[] = ["folder", "run", "time", "color", "kind", "set"];
export function setBy(by: By) {
	close();
	if (by === "set" && !marks.sets().length) return;
	ui.by = by;
	ui.steps = ui.steps.filter((s) => s.k !== "like" && s.k !== "copies");
	refresh(720);
}
export function key(event: KeyboardEvent) {
	const k = event.key;
	if (k === "Escape") {
		event.preventDefault();
		back();
		return;
	}
	if (!ui.sheet && (event.ctrlKey || event.metaKey) && k.toLowerCase() === "z") {
		event.preventDefault();
		void historyStep(event.shiftKey);
		return;
	}
	if (ui.sheet && k === "Tab") {
		const nodes = Array.from(
			document.querySelectorAll<HTMLElement>("#sheet button:enabled,#sheet input,#sheet textarea,#sheet a[href]"),
		);
		const index = nodes.indexOf(document.activeElement as HTMLElement);
		event.preventDefault();
		nodes[(index + (event.shiftKey ? -1 : 1) + nodes.length) % nodes.length]?.focus();
	}
	if (ui.sheet || event.metaKey || event.ctrlKey || event.altKey) return;
	if (event.target instanceof HTMLInputElement) {
		if (event.isComposing) return;
		if (k === "Enter") go();
		if (k === "Backspace" && !ui.text) back();
		if (k === "ArrowDown") document.getElementById("wall")!.focus();
		return;
	}
	const arrow = (
		{ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] } as Record<string, number[]>
	)[k];
	if (
		(arrow || k === "Enter" || k === " ") &&
		(event.target as HTMLElement).closest("audio,video,pre,canvas[tabindex]")
	)
		return;
	if (arrow) {
		event.preventDefault();
		if (ui.one) return turn(arrow[0] || arrow[1]);
		const item = wall.step(arrow[0], arrow[1]);
		if (item) {
			wall.focus = item;
			wall.near(item);
			wall.wake();
			document.getElementById("wall")!.focus();
			ui.render();
		}
		return;
	}
	if (["Enter", " "].includes(k) && !(event.target as HTMLElement).closest("button,audio,video")) {
		event.preventDefault();
		if (ui.one) close(true);
		else if (wall.focus) openOne(wall.focus);
	}
	if (k.toLowerCase() === "k") mark(active(), "kept");
	if (k.toLowerCase() === "x") mark(active(), "out");
	if (k.toLowerCase() === "t") sheet("take");
	if (k === "?") sheet("keys");
	if (k.toLowerCase() === "l") related("like");
	if (k.toLowerCase() === "r") related("run");
	if (k === "0") wall.fit();
	if (k === "+" || k === "=") wall.zoom(1.6);
	if (k === "-") wall.zoom(1 / 1.6);
	if (/^[1-6]$/.test(k)) setBy(layouts[Number(k) - 1]);
	if (k === "/") {
		event.preventDefault();
		close();
		document.getElementById("q")!.focus();
	}
}

function positionLabels() {
	const { x, y, z } = wall.cam;
	for (const label of document.querySelectorAll<HTMLElement>("[data-b]")) {
		const b = wall.placed.blocks[Number(label.dataset.b)];
		if (!b) continue;
		const w = b.w * z,
			l = (b.x - x) * z,
			t = (b.y - y) * z;
		label.hidden =
			w <= (wall.placed.blocks.length > 90 ? 104 : innerWidth < 720 ? 34 : 40) ||
			l >= wall.W ||
			t >= wall.H ||
			l + w <= 0;
		label.style.transform = "translate(" + Math.max(l, Math.min(0, l + w - 90)) + "px," + t + "px)";
		label.style.maxWidth = w - 8 + "px";
		label.classList.toggle("tight", w < 92);
	}
}
export function refresh(ms = 620, stay = false) {
	if (!wall) return;
	const steps = ui.text.trim() ? [...ui.steps, typed()] : ui.steps;
	ui.list = apply(steps, marks);
	ui.suggestions = ui.list.length > 3 ? splits(ui.list) : [];
	document.body.classList.toggle("narrowed", !!ui.steps.length);
	if (!stay) wall.fit();
	const placed = place(group(ui.list, ui.by, steps, marks), wall.W - 10, wall.H - 10, innerWidth < 720);
	for (let i = 0; i < placed.rect.length; i += 4) {
		placed.rect[i] += 5;
		placed.rect[i + 1] += 5;
	}
	for (const b of placed.blocks) {
		b.x += 5;
		b.y += 5;
	}
	if (wall.focus && !ui.list.includes(wall.focus)) {
		const old = wall.placed.items.indexOf(wall.focus);
		wall.focus =
			document.activeElement?.id === "wall"
				? (placed.items[Math.min(Math.max(0, old), placed.items.length - 1)] ?? null)
				: null;
	}
	wall.hover = null;
	wall.show(placed, ms);
	ui.render();
}
export function start() {
	wall = new Wall(document.querySelector("#gl")!, document.querySelector("#ink")!, document.querySelector("#mids")!);
	wall.marks = marks;
	wall.onFrame = positionLabels;
	const boot = async () => {
		const chips = await load();
		if (lib.root) await marks.load(toast);
		findRuns();
		wall.resize();
		wall.reset(chips);
		ui.ready = true;
		refresh(700);
		previews();
	};
	let timer = 0;
	const update = () => {
		if (ui.one && !lib.byId.has(ui.one.id)) close();
		clearTimeout(timer);
		timer = 0;
		findRuns();
		marks.index();
		refresh(450, true);
		previews();
	};
	lib.onError = toast;
	lib.onChip = (i, p) => wall.chip(i, p);
	lib.onChange = (what) => {
		if (what === "found" && lib.items.length === lib.next && lib.items.length === lib.left) {
			lib.chipSize = lib.next > 20000 ? 16 : 32;
			wall.reset([]);
		} else if (what === "found" && wall.needsReload()) {
			location.reload();
			return;
		}
		if (what === "read") {
			ui.render();
			timer ||= window.setTimeout(update, 1200);
		} else update();
	};
	wall.onLost = () => location.reload();
	new ResizeObserver(() => {
		wall.resize();
		if (ui.ready) refresh(0, true);
	}).observe(wall.canvas.parentElement!);
	document.addEventListener("keydown", key);
	connect(boot);
}

export const active = () => ui.one ?? wall.focus ?? wall.hover;
export const size = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB");
export const pathOf = (it: Item) =>
	(lib.root.replace(/[\\/]$/, "") + "/" + it.path).replaceAll("/", lib.root.includes("\\") ? "\\" : "/");
export async function copy(text: string, message: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast(message);
	} catch {
		toast("Could not access the clipboard");
	}
}
export function related(k: "run" | "like") {
	const it = active();
	if (it && (k === "run" || it.lab))
		go(
			{
				k,
				v: k === "run" ? it.run : String(it.id),
				label: k === "run" ? it.prompt || it.name : "Like " + it.name.replace(/\.\w+$/, ""),
			},
			true,
		);
}
export function openOne(it: Item, direction = 0) {
	ui.direction = direction;
	ui.one = wall.focus = it;
	wall.hover = null;
	wall.video(null);
	document.body.dataset.one = "";
	wall.fade = 0.07;
	wall.wake();
	ui.render();
}
export function turn(delta: number) {
	const items = wall.placed.items;
	if (items.length && ui.one) openOne(items[(items.indexOf(ui.one) + delta + items.length) % items.length], delta);
}
export function origin(it: Item, hold: HTMLElement) {
	const rect = wall.screenRect(it);
	if (!rect) return "none";
	const t = wall.canvas.getBoundingClientRect(),
		s = hold.parentElement!.getBoundingClientRect();
	return (
		"translate(" +
		(t.left + rect.x - s.left - hold.offsetLeft) +
		"px," +
		(t.top + rect.y - s.top - hold.offsetTop) +
		"px) scale(" +
		rect.w / hold.offsetWidth +
		"," +
		rect.h / hold.offsetHeight +
		")"
	);
}
export function close(animate = false) {
	const it = ui.one;
	if (!it) return;
	function finish() {
		if (ui.one !== it) return;
		ui.one = null;
		delete document.body.dataset.one;
		wall.fade = 1;
		wall.wake();
		ui.render();
		document.getElementById("wall")!.focus();
	}
	const hold = document.getElementById("hold");
	if (animate && hold && !wall.calm.matches)
		hold.animate([{ transform: hold.style.transform || "none" }, { transform: origin(it, hold) }], {
			duration: 240,
			easing: "cubic-bezier(.2,.8,.2,1)",
		}).onfinish = finish;
	else finish();
}

let gap = 0;
let dismissed: Item | null = null;
export function mark(it: Item | null, is: "kept" | "out") {
	if (!it) return;
	marks.toggle(it, is);
	wall.stroke(it);
	ui.render();
	dismissed = marks.isOut(it) && it === wall.focus ? it : null;
	if (ui.one === it && marks.isOut(it) && !ui.steps.some((s) => s.k === "out")) {
		const next = wall.placed.items[wall.placed.items.indexOf(it) + 1];
		setTimeout(
			() => {
				if (next && ui.one === it && marks.isOut(it)) openOne(next, 1);
			},
			wall.calm.matches ? 0 : 260,
		);
	}
	clearTimeout(gap);
	const settle = () => {
		if (ui.one) {
			gap = window.setTimeout(settle, 250);
			return;
		}
		if (marks.out().length || ui.steps.some((s) => s.k === "out" || s.k === "kept")) refresh(620, true);
	};
	gap = window.setTimeout(settle, 1100);
}
export async function historyStep(redo = false) {
	if (ui.busy) return;
	clearTimeout(gap);
	ui.busy = true;
	try {
		await marks.history(redo);
	} finally {
		ui.busy = false;
	}
	if (!redo && dismissed && !marks.isOut(dismissed) && lib.byId.has(dismissed.id)) {
		wall.focus = dismissed;
		dismissed = null;
	}
	refresh(420, true);
}
