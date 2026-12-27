import { writeFile, unlink, copyFile, link, constants } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Entry } from "./files";

// Keep the batch together. Remember the shell identity, even when names repeat.
const windows = String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName Microsoft.VisualBasic
$batch=Get-Content -LiteralPath $env:MM_BATCH -Raw -Encoding UTF8 | ConvertFrom-Json
$shell=New-Object -ComObject Shell.Application
$bin=$shell.NameSpace(10)
$known=@{}
foreach($item in $bin.Items()){$known[$item.Path]=$item}
if($batch.undo){
 foreach($file in $batch.entries){
  $item=$known[$file.dest]
  if(!$item -or (Test-Path -LiteralPath $file.src)){throw 'The item is unavailable'}
  $original=[IO.Path]::Combine($item.ExtendedProperty('System.Recycle.DeletedFrom'),$item.ExtendedProperty('System.FileName'))
  if($original -ne $file.src){throw 'The item changed'}
 }
 foreach($file in $batch.entries){
  $known[$file.dest].InvokeVerb('undelete')
  for($n=0;$n -lt 100 -and !(Test-Path -LiteralPath $file.src);$n++){Start-Sleep -Milliseconds 50}
  if(!(Test-Path -LiteralPath $file.src)){throw 'Could not restore'}
 }
}else{
 $byPath=@{}
 foreach($file in $batch.entries){
  $byPath[$file.src]=$file
  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($file.src,'OnlyErrorDialogs','SendToRecycleBin','ThrowException')
 }
 foreach($item in $bin.Items()){
  if($known.ContainsKey($item.Path)){continue}
  $original=[IO.Path]::Combine($item.ExtendedProperty('System.Recycle.DeletedFrom'),$item.ExtendedProperty('System.FileName'))
  if($byPath.ContainsKey($original)){$byPath[$original].dest=$item.Path}
 }
}
[IO.File]::WriteAllText($env:MM_BATCH,($batch|ConvertTo-Json -Depth 5 -Compress))
`;
export async function recycle(entries: Entry[], undo: boolean, dir: string, checkpoint: () => void) {
	const manifest = join(dir, crypto.randomUUID() + ".batch");
	if (process.platform !== "win32") return desktopTrash(entries, undo, checkpoint);
	// A volume can refuse recycling. Retain a recovery copy until the shell confirms receipt.
	if (!undo) {
		for (const e of entries) {
			if (e.backup && existsSync(e.backup)) continue;
			const backup = join(dir, crypto.randomUUID() + ".restore");
			try {
				await link(e.src, backup);
			} catch {
				await copyFile(e.src, backup, constants.COPYFILE_EXCL);
			}
			e.backup = backup;
		}
		checkpoint();
	}
	const pending = entries.filter((e) => !undo || !e.backup);
	if (undo)
		for (const e of entries)
			if (e.backup) {
				await copyFile(e.backup, e.src, constants.COPYFILE_EXCL);
				await unlink(e.backup);
				delete e.backup;
			}
	if (!pending.length) return;
	await writeFile(manifest, JSON.stringify({ entries: pending, undo }), { flag: "wx" });
	try {
		const p = Bun.spawn(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", windows], {
			windowsHide: true,
			env: { ...process.env, MM_BATCH: manifest },
			stdout: "ignore",
			stderr: "ignore",
			timeout: 120000,
		});
		if (await p.exited) throw Error("Windows could not complete the operation. Check the Recycle Bin.");
		const saved = (await Bun.file(manifest).json()).entries as Entry[];
		if (!undo) {
			const disposable: string[] = [];
			for (const [i, e] of pending.entries()) {
				e.dest = saved[i].dest;
				if (e.dest && existsSync(e.dest) && e.backup) {
					disposable.push(e.backup);
					delete e.backup;
				}
			}
			checkpoint();
			for (const backup of disposable) await unlink(backup);
		}
	} finally {
		await unlink(manifest);
	}
}

// Use the desktop's native trash, saving its exact item identifier for undo.
async function desktopTrash(entries: Entry[], undo: boolean, checkpoint: () => void) {
	const run = async (...cmd: string[]) => {
		const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "ignore", timeout: 30000 });
		const text = await new Response(p.stdout).text();
		if (await p.exited) throw Error("Could not complete the operation. Check the trash.");
		return text.trim();
	};
	if (process.platform === "darwin") {
		for (const e of entries) {
			const action = undo
				? "move (POSIX file (item 2 of argv) as alias) to (POSIX file (item 1 of argv) as alias)"
				: "delete (POSIX file (item 1 of argv) as alias)";
			const dest = await run(
				"osascript",
				"-e",
				"on run argv",
				"-e",
				'tell application "Finder"',
				"-e",
				"set resultItem to " + action,
				"-e",
				"return POSIX path of (resultItem as alias)",
				"-e",
				"end tell",
				"-e",
				"end run",
				undo ? join(e.src, "..") : e.src,
				e.dest,
			);
			if (!undo) e.dest = dest;
			checkpoint();
		}
		return;
	}
	const listing = async () =>
		new Map(
			(await run("gio", "trash", "--list")).split("\n").map((line) => {
				const [uri, ...path] = line.split("\t");
				return [uri, path.join("\t")] as const;
			}),
		);
	if (undo) {
		for (const e of entries) await run("gio", "trash", "--restore", e.dest);
		return;
	}
	const before = await listing();
	await run("gio", "trash", "--", ...entries.map((e) => e.src));
	for (const [uri, path] of await listing()) {
		const entry = entries.find((e) => e.src === path);
		if (entry && !before.has(uri)) entry.dest = uri;
	}
	checkpoint();
	if (entries.some((e) => !e.dest)) throw Error("Check the trash for these files.");
}
