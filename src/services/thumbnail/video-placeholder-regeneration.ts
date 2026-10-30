/**
 * Replaces stored SVG placeholder thumbnails of videos with real FFmpeg frames.
 *
 * Earlier ingestion stored a placeholder for every clip shorter than its 5 s seek. Ingestion now retries from
 * the first frame, but existing rows keep the placeholder until this pass regenerates them.
 */

import { and, like } from 'drizzle-orm';
import { db } from '@/lib/drizzle';
import { videos } from '@/lib/drizzle/schema';
import { serverLogger } from '@/lib/logger/server-logger';
import type { AuthorizedRootRegistry } from '@/server/security/authorized-roots';
import { resolveMediaAssetReference } from '@/server/security/media-asset-reference';
import { visibleAssetLifecycleCondition } from '@/services/media-core/canonical-media-persistence';
import { thumbnailUnifiedService } from '@/services/thumbnail/thumbnail-unified.service';

const logger = serverLogger.withContext('VideoPlaceholderRegeneration');

/** Base64 of `<svg`: stored placeholders start with it, real WebP/GIF/JPEG thumbnails never do. */
const SVG_PLACEHOLDER_PREFIX = 'PHN2Zy';

// ponytail: sequential and retried on every startup for files FFmpeg cannot decode; add a failure marker column if
// a library accumulates many permanently broken videos.
export async function regeneratePlaceholderVideoThumbnails(
	registry: AuthorizedRootRegistry
): Promise<{ failed: number; regenerated: number; total: number }> {
	const rows: Array<{ id: string }> = await db
		.select({ id: videos.id })
		.from(videos)
		.where(and(like(videos.thumbnail, `${SVG_PLACEHOLDER_PREFIX}%`), visibleAssetLifecycleCondition(videos.assetId)));
	let regenerated = 0;
	for (const { id } of rows) {
		try {
			const reference = { assetId: id, assetType: 'video' as const };
			await resolveMediaAssetReference(registry, reference, 'index');
			const source = await resolveMediaAssetReference(registry, reference, 'read');
			const result = await thumbnailUnifiedService.getThumbnail('video', id, { force: true }, source.absolutePath);
			if (result.success) regenerated++;
		} catch (error) {
			logger.warn('Could not regenerate a video placeholder thumbnail', {
				error: error instanceof Error ? error.message : String(error),
				videoId: id,
			});
		}
	}
	if (rows.length > 0) logger.info('Video placeholder thumbnails processed', { regenerated, total: rows.length });
	return { failed: rows.length - regenerated, regenerated, total: rows.length };
}
