import { Database } from "bun:sqlite";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Optional, offline export. The running application never opens a legacy database.
const [file, folder] = Bun.argv.slice(2);
if (!file || !folder) throw Error("Usage: bun src/export-notes.ts <database copy> <new folder>");
const db = new Database(file, { readonly: true });
try {
	const notes = db.query("select title,content from Note order by title").all() as { title: string; content: string }[];
	const prompts = db.query("select name,description,content,notes from Prompt order by name").all() as {
		name: string;
		description: string;
		content: string;
		notes: string;
	}[];
	mkdirSync(folder);
	function save(name: string, title: string, parts: string[]) {
		writeFileSync(join(folder, name + ".md"), ["# " + title, ...parts.filter(Boolean)].join("\n\n") + "\n", {
			flag: "wx",
		});
	}
	notes.forEach((n, i) => save("Note " + (i + 1), n.title, [n.content]));
	prompts.forEach((p, i) => save("Prompt " + (i + 1), p.name, [p.description, p.content, p.notes]));
	console.log("Exported", notes.length, "notes and", prompts.length, "prompts");
} finally {
	db.close();
}
