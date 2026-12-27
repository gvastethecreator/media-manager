import { expect, test } from "bun:test";
import { lib, type Item } from "./data";
import { apply, group } from "./narrow";
import { place } from "./layout";
import { Marks } from "./marks";

test("narrow words and phrases, then fit every match without overlap", () => {
	const marks = new Marks();
	const previous = lib.sorted;
	try {
		lib.sorted = Array.from(
			{ length: 6403 },
			(_, i) =>
				({
					i,
					id: i + 1,
					dir: "folder-" + (i % 11),
					name: String(i),
					fp: String(i + 1),
					path: "photo-" + i,
					w: i % 3 ? 600 : 1200,
					h: 800,
					kind: "picture",
					text: i < 106 ? " moth rust " : " moth blue ",
					phrases: i < 42 ? ["eyespots", "black velvet"] : i < 59 ? ["black velvet"] : [],
				}) as Item,
		);
		const steps = [{ k: "word", v: "moth rust", label: "moth rust" }] as const;
		const word = apply([...steps], marks);
		expect(word.length).toBe(106);
		const phrase = { k: "phrase", v: "black velvet", label: "black velvet" } as const;
		expect(apply([...steps, phrase], marks)).toHaveLength(59);
		const matches = apply([...steps, phrase, { k: "phrase", v: "eyespots", label: "eyespots" }], marks);
		expect(matches).toHaveLength(42);
		for (const list of [matches.slice(0, 1), matches, lib.sorted])
			for (const [w, h] of [
				[1610, 762],
				[370, 580],
			]) {
				const { rect, items } = place(group(list, "folder", [], marks), w, h, w < 500);
				expect(new Set(items).size).toBe(list.length);
				const boxes = [];
				for (let i = 0; i < rect.length; i += 4) {
					const [x, y, a, b] = rect.subarray(i, i + 4);
					expect(x >= -0.01 && y >= -0.01 && x + a <= w + 0.02 && y + b <= h + 0.02 && a > 0 && b > 0).toBeTrue();
					boxes.push([x, y, x + a, y + b]);
				}
				let row: number[][] = [];
				for (const b of boxes.sort((a, b) => a[1] - b[1])) {
					row = row.filter((other) => other[3] > b[1] + 0.01);
					expect(row.every((other) => other[2] <= b[0] + 0.01 || b[2] <= other[0] + 0.01)).toBeTrue();
					row.push(b);
				}
			}
		const step = { k: "set", v: "Deck", label: "Deck" } as const;
		const deck = { key: "s:Deck", label: "Deck", items: matches.slice(0, 2), step };
		const rest = { key: "rest", label: "Not in a set", items: lib.sorted.filter((item) => !deck.items.includes(item)) };
		for (const [w, h] of [
			[1610, 762],
			[370, 580],
		]) {
			for (const groups of [[deck], [deck, rest]]) {
				const { blocks } = place(groups, w, h, w < 500);
				expect(blocks[0].labelHeight).toBeGreaterThanOrEqual(14);
				expect(blocks[0].w).toBeGreaterThan(40);
			}
		}
	} finally {
		lib.sorted = previous;
	}
});
