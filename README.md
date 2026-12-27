# Media Manager

Open a folder and see the whole collection on one table. Type a few words from a filename, a note or a generation prompt. As the results narrow, each picture gets more space.

![Illustrations grouped by folder on the table](docs/assets/table.webp)

## Open a folder

Build from source below (`dist/media-manager.exe` on Windows) or start the server directly with Bun. When running `media-manager.exe` on Windows, keep its console open while you work. The table opens in your browser at `http://127.0.0.1:48400`. Click **Open a folder** and paste the path or browse to it. The app reads subfolders in place and watches for changes. You can start searching while it reads.

Use the folder labels, colors, months and **Narrow by** suggestions to refine a search. Select **Run** to compare variations. Use the wheel or pinch to zoom. Click an image to see its prompt, model and seed when available.

![Two moths circled in yellow and one set aside](docs/assets/selection.webp)

## Make a selection

| Key | Action |
| --- | --- |
| `/`, then `Enter` | Search, then pin the words as a step |
| Arrows, `Enter` | Move between files and open one |
| `K` or `X` | Circle a favorite or set a file aside. Press again to clear the mark |
| `R` or `L` | Find the same run or similar pictures |
| `1` through `6` | Group by folder, run, time, color, kind or saved set |
| `+`, `-`, `0` | Zoom in, zoom out or fit everything |
| `T` | Open **Take** |
| `Ctrl Z`, `Ctrl Shift Z` | Undo or redo |
| `Esc`, `?` | Go back one step or see the shortcuts |

**Take** can save your picks as a named set, copy their paths, export a contact sheet, or copy or move the files. Add a note by opening the set. Copy and move keep both files when names collide. **Extra copies** groups matching files. Check them before sending anything to the Recycle Bin. For files over 64 MB the comparison uses the size and the first and last megabyte.

**Out** only hides a file. **Send to the Recycle Bin** acts on all files marked Out, including ones outside the current search. Undo a move or a trip to the Recycle Bin with `Ctrl Z`. Keep the destination intact and the original path free. Emptying the Recycle Bin can prevent recovery. Copying and exporting leave the originals in place.

The browser handles clip and sound playback, PDF pages and self-contained 3D models. Preview support depends on the file format, available codecs and graphics hardware. A damaged file keeps its place with an explanation.

## Where the data lives

- The program listens on the loopback interface. All assets, fonts and viewers are bundled. No account or internet connection is needed.
- After the first mark, `media-manager.json` stores marks, sets and notes in the open folder. The previous day's version is kept in `media-manager.json.bak`. Back these up with your pictures.
- On Windows the per-folder cache is under `%LOCALAPPDATA%\Media Manager`. It includes a file index, thumbnails, a transfer journal and any marks saved locally for read-only folders. To rebuild the index, close the program and remove only the two SQLite caches and their sidecars. Keep the journal and local marks.
- The app reads files directly. It never imports a previous database automatically. To export notes and saved prompts, run `bun src/export-notes.ts <database-copy> <new-folder>` on a separate copy of a closed database. It creates Markdown files in a new directory.

## Build from source

Use Bun 1.5.0. Run the build on the target operating system. On Windows the result is a single file in `dist/media-manager.exe`.

```sh
bun install --frozen-lockfile
bun --hot src/server/main.ts <folder>
```

Omit the folder to start at the welcome screen. Use `--no-open` to leave the browser closed, `--port` for a different loopback port and `--index` for a separate cache directory.

```sh
bun run check
bun run test
bun run build
```

The website lives in `docs/` with English and Spanish pages. Its screenshots use generated sample files.

[MIT license](LICENSE)
