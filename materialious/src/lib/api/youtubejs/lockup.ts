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

const COUNT_SUFFIX: Record<string, number> = {
	k: 1e3,
	mil: 1e3,
	mila: 1e3,
	m: 1e6,
	mln: 1e6,
	mio: 1e6,
	b: 1e9,
	bn: 1e9,
	mrd: 1e9
};

/**
 * The number a card's count text states: "444K views", "1.1B", "1,234 views", "1,2 Mln di visualizzazioni",
 * "66 watching". "No views" and its Italian and Spanish forms are 0. None when the text is no count.
 */
export function countOfText(text: string | undefined | null): number | undefined {
	const value = (text ?? '').trim();
	if (value === '') return undefined;
	if (/^(no|nessuna|ninguna|aucune|keine)\b/i.test(value)) return 0;
	const found = /^(\d[\d.,\s\u00A0]*)\s*([\p{L}]+)?/u.exec(value);
	if (!found) return undefined;
	const suffix = COUNT_SUFFIX[(found[2] ?? '').toLowerCase()];
	const digits = found[1].trim();
	if (suffix === undefined) {
		const plain = Number(digits.replace(/[.,\s\u00A0]/g, ''));
		return Number.isFinite(plain) ? plain : undefined;
	}
	const amount = Number(digits.replace(',', '.'));
	return Number.isFinite(amount) ? Math.round(amount * suffix) : undefined;
}

/** The badges of every overlay of a thumbnail, whichever kind of overlay carries them. */
export function allBadges(overlays: readonly unknown[]): { text?: string; badge_style?: string }[] {
	return overlays.flatMap((overlay) =>
		listOf((overlay as { badges?: { text?: string; badge_style?: string }[] } | undefined)?.badges)
	);
}

const LIVE_BADGE = /^(live|in diretta|en directo|en direct|im livestream)\b/i;
const VIEWERS = /\b(watching|viewers|spettatori|in visione|espectadores|spectateurs|zuschauer)\b/i;
const UPCOMING =
	/^(scheduled|premieres|upcoming|programmato|in programma|in anteprima|programado|prévu)/i;

/**
 * What a video card says about being live: a LIVE badge on the thumbnail (whatever overlay carries it), a count
 * of viewers where the views would be, or a scheduled start in the age. The views of a live are its viewers.
 */
export function lockupStats(
	rows: readonly (readonly string[])[],
	badges: readonly { text?: string; badge_style?: string }[]
): { viewCount?: number; liveNow: boolean; isUpcoming: boolean } {
	const cells = rows.flat().map((cell) => cell.trim());
	const liveBadge = badges.some(
		(badge) => LIVE_BADGE.test((badge.text ?? '').trim()) || /LIVE/.test(badge.badge_style ?? '')
	);
	const liveNow = liveBadge || cells.some((cell) => VIEWERS.test(cell));
	const isUpcoming = !liveNow && cells.some((cell) => UPCOMING.test(cell));
	const views = rows
		.map((row) => row[0])
		.find((cell) => cell !== undefined && countOfText(cell) !== undefined);
	return { viewCount: countOfText(views), liveNow, isUpcoming };
}

/**
 * The same for a search result's video renderer. youtubei's `is_live` is not used: it is true for every card
 * without a time overlay, a scheduled one among them. A scheduled start wins over any live mark.
 */
export function rendererStats(video: {
	countText: string;
	badges: readonly { label?: string; style?: string }[];
	overlayStyle?: string;
	upcoming?: Date;
}): { liveNow: boolean; isUpcoming: boolean; startsAt: number } {
	const startsAt = Math.floor((video.upcoming?.getTime() ?? NaN) / 1000);
	const isUpcoming = video.upcoming !== undefined;
	const liveNow =
		!isUpcoming &&
		(video.badges.some(
			(badge) =>
				badge.style === 'BADGE_STYLE_TYPE_LIVE_NOW' || LIVE_BADGE.test((badge.label ?? '').trim())
		) ||
			video.overlayStyle === 'LIVE' ||
			VIEWERS.test(video.countText));
	return { liveNow, isUpcoming, startsAt: Number.isFinite(startsAt) ? startsAt : 0 };
}
