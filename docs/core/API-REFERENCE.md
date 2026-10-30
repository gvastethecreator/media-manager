# API reference

Local development API: `http://localhost:4000/api`. Responses are JSON, binaries (originals and thumbnails), preview SVG, or SSE on specific endpoints.

This page describes mounted route families and their main contracts. [route-registry.ts](../../src/server/route-registry.ts) owns API mounts; [index.ts](../../src/server/index.ts) owns `/health`. Resolve exact payloads and status codes from the mounted module in `src/server/routes/` and its existing HTTP tests. A service method does not establish a public endpoint.

## Base URL and conventions

- Local server: `http://localhost:4000`
- API base: `http://localhost:4000/api`

Routes outside `/api`:

- `GET /health`
- Compatibility redirect from `/search` to `/api/search`

## System and background work

| Base | Route module | Purpose |
| --- | --- | --- |
| `/api/system` | `system.ts` | System health and utilities |
| `/api/activity` | `activity.ts` | Activity |
| `/api/queue` | `queue.ts` | Background work |

Global `/api/stats/*` and `/api/system/stats` requests return `410` with `AUTHORIZED_SCOPE_REQUIRED`. Global aggregates remain unavailable until they can respect authorized media roots.

### Database backups

`backups.ts` runs the `db:backup` CLI (`scripts/db/safe-backup.ts`) in a child process. Backups go to `MEDIA_MANAGER_BACKUP_DIR`, or to a `backups` folder next to the SQLite file in `DATABASE_URL`. The directory must be outside the workspace. Only one create or restore runs at a time.

- `GET /api/backups` returns `{ backups, operation }`. Each backup has `id` (file name), `byteSize`, `createdAt`, `sha256`, `restoreVerified`, `schemaVersion`, and `appVersion`. `operation` is the latest create or restore: `kind`, `status` (`running`, `succeeded`, `failed`), `backupId`, `restoredFile`, `message`, `startedAt`, and `finishedAt`.
- `POST /api/backups` returns `202` and starts a verified backup of the live database. Poll `GET /api/backups` for the result.
- `POST /api/backups/:id/restore` returns `202`. It verifies the backup again and writes a new file in the `restored` folder of the backup directory. It never overwrites a file or the live database. The `id` must be a listed backup file name: an invalid name returns `400` and an unknown one returns `404`. A running operation returns `409`.

Restore does not switch the running app. To use the restored copy, stop the app and start it with `DATABASE_URL` pointing at that file. As an alternative, replace the library file with it while the app is stopped. Move the current file and its `-wal` and `-shm` files aside first.

## Folders

Base: `/api/folders`

- `GET /`
- `GET /tree`
- `GET /root`
- `GET /:id`
- `POST /`
- `PUT /:id`
- `DELETE /:id`
- `GET /:id/ancestors`
- `GET /:id/files`
- `GET /:id/files/stats`
- `GET /:id/preview`
- `POST /:id/reindex`
- `POST /:id/reindex/cancel`

This family covers folder navigation, structure, previews, content, and reindexing by authorized folder ID.

`POST /api/folders/:id/reindex` requires an authorized folder with index permission. It returns `400` with `UNSUPPORTED_REINDEX_OPTION` if `skipThumbnails` or `skipMetadata` is `true`. It emits `folder:progress` events after each physical folder and returns `cancelled: true` when the run was stopped.

`POST /api/folders/:id/reindex/cancel` stops a running reindex after the folder being synced and returns `{ cancelled }`. Each folder sync commits on its own, so a stopped run keeps the folders already indexed and does not mark unvisited folders as missing; the next reindex finishes the rest.

Retired reindex endpoints return `410`:

| Endpoint | Code | Successor |
| --- | --- | --- |
| `POST /api/folders/reindex-all` | `AUTHORIZED_ROOTS_REQUIRED` | Reindex an authorized folder by ID |
| `POST /api/folders/reindex` | `LEGACY_REINDEX_RETIRED` | `POST /api/folders/:id/reindex` |

## Images

Base: `/api/images`

- `GET /`
- `GET /favorites`
- `GET /by-hash/:hash`
- `GET /folder/:folderId`
- `GET /folder/:folderId/count`
- `POST /`
- `GET /:id/stats`
- `PATCH /:id`
- `POST /:id/tags`
- `DELETE /:id`
- `DELETE /batch`
- `POST /:id/thumbnail/generate`
- `GET /:id/thumbnail`
- `GET /:id/content`
- `GET /:id/original`
- `GET /:id`

This family covers image CRUD, favorites and batch operations, thumbnails and original bytes, and queries by folder, hash, and stats.

## Video and audio

### Videos

Base: `/api/videos`

This family includes list, detail, favorites, delete, and other video-domain endpoints.

### Audio

Base: `/api/audio`

Endpoints in `audios.effect.ts`:

- `GET /`
- `GET /favorites`
- `GET /stats/format`
- `GET /by-hash/:hash`
- `GET /folder/:folderId`
- `GET /folder/:folderId/count`
- `GET /:id/waveform`
- `GET /:id`
- `GET /:id/stats`
- `POST /`
- `PATCH /:id`
- `DELETE /:id`
- `DELETE /batch`

Preview routes:

- `GET /api/audio-waveforms/:id/waveform`
- `GET /api/audio-waveforms/:id/info`
- `GET /api/audio-waveforms/:id/waveform/preview`

## Organizers and worldbuilding

| Base | Mounted module | Operations |
| --- | --- | --- |
| `/api/albums` | `albums.effect.ts` | List, detail, CRUD, relations, and content |
| `/api/collections` | `collections.effect.ts` | List, detail, CRUD, relations, and content |
| `/api/characters` | `characters.effect.ts` | List, detail, CRUD, favorites, and relations |
| `/api/places` | `places.effect.ts` | Place operations |
| `/api/concepts` | `concepts.effect.ts` | Concept operations |
| `/api/prompts` | `prompts.effect.ts` | Prompt operations |

`secondary-services.effect.ts` supplies the routers for `/api/groups`, `/api/wildcards`, `/api/notes`, `/api/properties`, and `/api/world-items`. Check each router before assuming that entity families share payloads or operations.

## Documents, JSON, 3D, and uploaded images

`file-services.effect.ts` mounts several sub-APIs.

### 3D

Base: `/api/file3ds`

Operations: list, detail, CRUD, and `GET /:id/thumbnail`.

### Documents

Base: `/api/documents`

Operations: list, detail, CRUD, `GET /:id/preview`, `GET /:id/images`, `GET /:id/content`, and `GET /:id/download`. Content serves the authorized original inline; download serves it as an attachment.

### JSON files

Base: `/api/json-files`

Operations: list, detail, CRUD, `GET /:id/preview`, and `GET /:id/images`.

### Uploaded images

Base: `/api/uploaded-images`

- `GET /stats`
- `GET /`
- `GET /:id`
- `POST /upload`
- `POST /`
- `PUT /:id`
- `DELETE /:id`

## Filesystem and download

The client never sends a raw filesystem path. Routes take an authorized root reference or an asset identity.

### Filesystem

Base: `/api/files`

Live endpoints:

- `GET /roots`
- `GET /directory` with an authorized query reference
- `GET /content` with `assetId` and `assetType`, or an authorized query reference
- `POST /assets/move` with `assets` and `targetFolderId`
- `GET /recovery-status`
- `POST /recovery/reconcile`

These raw mutations return `410` with `DOMAIN_OPERATION_REQUIRED`:

- `POST /directory`
- `PUT /rename`
- `POST /copy`
- `POST /move`

Move assets with `POST /api/files/assets/move` and a `targetFolderId`.

### Downloads

Base: `/api/download`

- `POST /` with `{ "asset": { "assetId", "assetType" } }` or an authorized `source`
- `GET /` with `assetId` and `assetType`, or an authorized query reference

Both flows return `Content-Type`, `Content-Length`, `Content-Disposition` with an encoded name, and `X-Content-Type-Options: nosniff`.

## Search

Base: `/api/search`

- `GET /`
- `GET /images`
- `GET /fts`

Search supports global search by query, image-specific search, and FTS search over images, videos, audio, and documents. The `files_fts` index is kept in sync by triggers and verified in the background at startup. Each query word matches as a prefix ("suns" finds "sunset"), and every word must match. `GET /` uses FTS when it is ready and LIKE otherwise, and reports which one in `engine`. It stops scanning once the requested page is filled: when `hasMore` is `true`, `total` is a lower bound. The FTS response contains `items`, `total`, and `engine`. FTS results include a numeric `score` in ascending ranking order. `DISABLE_FTS5=1` selects the LIKE fallback; `SEARCH_FTS_REQUIRE=1` returns `503` with `required: true` when FTS is unavailable. Results remain filtered by root permissions.

## Metadata and thumbnails

### Metadata

- `/api/metadata`
- `/api/metadata-advanced`

`PUT /api/metadata/:id` updates one record. `PUT /api/metadata/bulk-update` accepts `{ updates: [{ id, data }] }` and returns `{ updated, errors }`. Advanced extraction and diagnosis remain under `/api/metadata-advanced`.

### Thumbnails

- `/api/thumbnails`
- `/api/thumbnails/unified`
- `/api/json`
- `/api/3d`

The preview system is split. Not every preview comes from the same router.

## Favorites, settings, profiles, and events

- Favorites: `/api/favorites`
- Settings: `/api/settings`
- Profiles: `/api/profiles`
- Events: `/api/events`

Use `POST /api/favorites/toggle` with `{ entityType, entityId }`, or `PUT /api/favorites/state` with an explicit `isFavorite` value. Former entity-specific `/:id/favorite` and `/batch/favorite` routes return `410` and identify `/api/favorites/toggle` as their successor.

`GET /api/events/stream` supports SSE.

## Reindex and operational logs

### Incremental reindex

Base: `/api/reindex`

### Reindex logs

Base: `/api/reindex-logs`

- `GET /stats`
- `GET /errors`
- `GET /warnings`
- `GET /summary`
- `POST /cleanup`
- `GET /recent`

## Debug and internal testing

The registry mounts these diagnostic routes only when `shouldEnableDevelopmentRoutes` permits them. They are not the product API:

- `/api/debug`
- `/api/debug-entity-types`
- `/api/test-characters`

## Types and service boundaries

Routes call services; services own Drizzle access; transformers own DTO conversion. Import the current entity contracts from `src/types/entities/<entity>/types.ts` and the existing schema files where present. Do not import legacy database types or assume that all entity families expose the same enriched shape. Preserve domain IDs, nullable fields, and serialization at the active route boundary.

## Consumer conventions

- Expect a mix of JSON, SVG, and binaries.
- Check whether an endpoint returns `data`, `pagination`, or a raw binary.
- Distinguish domain routes from technical routes.
- Confirm batch or specialized preview support before you add another operation.
