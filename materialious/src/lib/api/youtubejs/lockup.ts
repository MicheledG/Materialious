// Reading YouTube.js `LockupView` recommendations safely.
//
// A `LockupView` is not one shape: a video card usually carries its overlays
// (`content_image.overlays`, each with `badges`), but some — a recommendation
// whose response has not finished decorating it — carry no array at all.
// Iterating it unconditionally threw
// `Cannot read properties of undefined (reading 'forEach')`, which took the
// whole `/next` parse (and with it the playback) down for one card.
//
// Pure, so it is unit tested with `node --test` (test/youtube-lockup.test.ts).

/** `value` when it is an array, else none: whatever the response omitted. */
export function listOf<T>(value: readonly T[] | undefined | null): T[] {
	return Array.isArray(value) ? value : [];
}

/** The cards of a watch page's recommendation feed, if it is a list. */
export function recommendationsOf<T>(feed: readonly T[] | undefined | null): T[] {
	return listOf(feed);
}

/** The overlays a thumbnail view carries, if any. */
export function overlaysOf<T>(thumbnail: { overlays?: T[] } | undefined | null): T[] {
	return listOf(thumbnail?.overlays);
}

/** The badges an overlay carries, if any. */
export function badgesOf<T>(overlay: { badges?: T[] } | undefined | null): T[] {
	return listOf(overlay?.badges);
}

interface LockupText {
	text?: string;
	runs?: { endpoint?: { payload?: { browseId?: string } } }[];
}

/** The shape of a playlist's video card, as much of it as is read. */
export interface PlaylistLockup {
	content_id?: string;
	content_type?: string;
	content_image?: {
		image?: { url: string; width: number; height: number }[];
		overlays?: { badges?: { text?: string }[] }[];
	};
	metadata?: {
		title?: LockupText;
		metadata?: { metadata_rows?: { metadata_parts?: { text?: LockupText }[] }[] };
	};
}

/** `h:mm:ss`, `m:ss` or `s` as seconds; none when it is not a time. */
export function secondsOfClock(clock: string | undefined): number | undefined {
	if (!clock || !/^\d+(:\d{1,2}){0,2}$/.test(clock.trim())) return undefined;
	return clock
		.trim()
		.split(':')
		.reduce((total, part) => total * 60 + Number(part), 0);
}

/**
 * A playlist's video from its card. YouTube serves a playlist's videos as
 * `LockupView` cards now, where the older `PlaylistVideo` carried a duration
 * and an index of its own, so the page listed no video at all.
 */
export function playlistVideoOf(item: PlaylistLockup, index: number) {
	if (item.content_type !== 'VIDEO' || !item.content_id) return undefined;

	const clock = overlaysOf(item.content_image)
		.flatMap((overlay) => badgesOf(overlay))
		.map((badge) => secondsOfClock(badge.text))
		.find((seconds) => seconds !== undefined);

	const owner = item.metadata?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text;

	return {
		videoId: item.content_id,
		title: item.metadata?.title?.text ?? '',
		author: owner?.text ?? '',
		authorId: owner?.runs?.[0]?.endpoint?.payload?.browseId ?? '',
		lengthSeconds: clock ?? 0,
		index,
		indexId: String(index),
		thumbnails: listOf(item.content_image?.image)
	};
}

/** The number a playlist card's badge shows ("95 videos"), or 0. */
export function playlistVideoCountOf(item: {
	content_image?: { primary_thumbnail?: { overlays?: { badges?: { text?: string }[] }[] } };
}): number {
	for (const overlay of overlaysOf(item.content_image?.primary_thumbnail)) {
		for (const badge of badgesOf(overlay)) {
			const found = /(\d[\d,.]*)/.exec(badge.text ?? '');
			if (found) return Number(found[1].replace(/[,.]/g, '')) || 0;
		}
	}
	return 0;
}
