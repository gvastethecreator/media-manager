# Media Manager

Read README.md for the product, workflows and commands. Use Bun 1.5.0 and the existing lockfile. Keep the app, code and documentation in English. Update the English and Spanish website together.

- Keep the local server in src/server. Library handles scanning and the disposable SQLite caches. Reader and prompts extract metadata. Marks, files and recycle own persistent changes.
- Keep requests on the local origin. Use catalog IDs for file operations. Only the open-folder picker and the destination field accept paths. Skip links inside a library.
- Preserve originals and never overwrite a conflicting file. Only Take can move files or send them to the system trash. Keep the recovery journal and verify undo with disposable files you created.
- Keep React around the table. The table itself uses layout.ts, narrow.ts and wall.ts. Load heavy viewers on demand. Preserve keyboard, touch, reduced motion and the 2D renderer.
- Run bun run check, bun run test and bun run build. Exercise changes to the table in a browser. Use disposable folders for tests and never point them at a personal library or database.
- Keep secrets, media libraries, local databases, logs and built executables out of Git. Do not rewrite history.
