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
