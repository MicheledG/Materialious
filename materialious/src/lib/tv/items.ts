// What a card on the TV shows, read from the shapes the API returns. Pure, so it
// runs under `node --test`.

import { countText } from '../countText';
import { isShortItem } from '../filtering/shorts.js';

type Img = { url: string; width: number; height: number };

export type TvItem = {
	kind: 'video' | 'channel' | 'playlist';
	id: string;
	title: string;
	/** The line under the title: channel, views, age. */
	meta: string;
	/** The same line without the channel: views, age. */
	stats: string;
	thumb: string;
	/** "12:41", or empty for a live stream or a channel. */
	duration: string;
	live: boolean;
	/** How much was watched, 0 to 1. */
	progress: number;
	channelId: string;
	channel: string;
	/** The meta line in pieces, so a card can drop the views before the age (YouTube TV does). */
	parts?: { channel: string; views: string; age: string };
	/** A vertical clip from a Shorts tab. */
	short?: boolean;
	/** A watch-history entry, which the actions menu can remove. */
	historyEntry?: boolean;
	/** Listed on Home: the actions menu can keep it, or its channel, off Home. */
	home?: boolean;
	/** Why the engine put it on Home (reason code). */
	reason?: string;
	/** An entry of Watch later, Liked or an own playlist, which the actions menu can remove. */
	entry?: { listId: string; indexId: string; watchLater: boolean; liked: boolean };
	/** A channel the viewer follows: the actions menu can unsubscribe. */
	subscribed?: boolean;
};

export function clockText(totalSeconds: number): string {
	if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '';
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = Math.floor(totalSeconds % 60);
	const two = (n: number) => (n < 10 ? `0${n}` : `${n}`);
	return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

/** The thumbnail nearest to a card's width, preferring one a little larger. */
export function pickThumbnail(images: Img[] | null | undefined, wanted = 480): string {
	if (!images || images.length === 0) return '';
	const sized = images.filter((image) => image.width > 0);
	if (sized.length === 0) return images[0].url;
	const larger = sized.filter((image) => image.width >= wanted).sort((a, b) => a.width - b.width);
	if (larger.length > 0) return larger[0].url;
	return sized.sort((a, b) => b.width - a.width)[0].url;
}

/** The words a card's meta line is made of; the app's locale supplies them (format.ts). */
export type TvFormat = {
	views: (count: string) => string;
	watching: (count: string) => string;
	waiting: (count: string) => string;
	none: () => string;
	/** A server text with a date in it, "Premiered Mar 3, 2024". */
	dated: (text: string) => string;
	scheduled: (epochSeconds: number) => string;
	videos: (count: number) => string;
	subscribers: (count: string) => string;
	/** The decimal mark of the viewer's language. */
	decimal: () => string;
	/** How long before `now` the epoch (seconds) lies. */
	ago: (epochSeconds: number, now: number) => string;
};

const englishFormat: TvFormat = {
	views: (count) => `${count} views`,
	watching: (count) => `${count} watching`,
	waiting: (count) => `${count} waiting`,
	none: () => 'No views',
	dated: (text) => text,
	scheduled: (epochSeconds) => `Scheduled for ${new Date(epochSeconds * 1000).toISOString()}`,
	videos: (count) => `${count} videos`,
	subscribers: (count) => `${count} subscribers`,
	decimal: () => '.',
	ago: (epochSeconds, now) => englishAge(epochSeconds, now)
};

let activeFormat: TvFormat = englishFormat;

export function setTvFormat(format: TvFormat | undefined) {
	activeFormat = format ?? englishFormat;
}

type Loose = Record<string, unknown>;

function englishAge(seconds: number, now: number): string {
	const ago = Math.max(0, Math.floor(now / 1000 - seconds));
	const units: [number, string][] = [
		[31536000, 'year'],
		[2592000, 'month'],
		[604800, 'week'],
		[86400, 'day'],
		[3600, 'hour'],
		[60, 'minute']
	];
	for (const [size, name] of units) {
		const count = Math.floor(ago / size);
		if (count >= 1) return `${count} ${name}${count === 1 ? '' : 's'} ago`;
	}
	return 'just now';
}

// A timestamp is worded by the UI locale; the server's own text is the fallback,
// because it is in whatever language that server was asked in.
function ageText(
	published: unknown,
	publishedText: unknown,
	now: number,
	format: TvFormat
): string {
	const seconds =
		typeof published === 'number'
			? published
			: typeof published === 'string'
				? Date.parse(published) / 1000
				: 0;
	if (seconds && Number.isFinite(seconds)) return format.ago(seconds, now);
	if (typeof publishedText !== 'string') return '';
	// A related video carries only the server's English "3 months ago": worded again by the UI locale.
	const approximate = relativeSeconds(publishedText);
	return approximate ? format.ago(now / 1000 - approximate, now) : format.dated(publishedText);
}

const UNIT_SECONDS: Record<string, number> = {
	s: 1,
	sec: 1,
	second: 1,
	m: 60,
	min: 60,
	minute: 60,
	h: 3600,
	hr: 3600,
	hour: 3600,
	d: 86400,
	day: 86400,
	w: 604800,
	wk: 604800,
	week: 604800,
	mo: 2592000,
	month: 2592000,
	y: 31536000,
	yr: 31536000,
	year: 31536000
};

/** How long ago an English "3 months ago", "7d ago" or "Streamed 2 weeks ago" says, or 0. */
export function relativeSeconds(text: string): number {
	const match = text.trim().match(/^(?:streamed|premiered)?\s*(\d+)\s*([a-z]+?)s?\s+ago$/i);
	if (!match) return 0;
	const unit = UNIT_SECONDS[match[2].toLowerCase()];
	return unit ? Number(match[1]) * unit : 0;
}

export function compactCount(value: number, format: TvFormat = activeFormat): string {
	const short = (size: number, suffix: string) =>
		`${(value / size).toFixed(1).replace('.0', '').replace('.', format.decimal())}${suffix}`;
	if (value >= 1e9) return short(1e9, 'B');
	if (value >= 1e6) return short(1e6, 'M');
	if (value >= 1e3) return short(1e3, 'K');
	return `${value}`;
}

/**
 * A comment in pieces of at most `lines` screen lines of about `width` characters: the TV scrolls
 * from one focusable piece to the next, so a piece has to fit the panel.
 */
export function commentChunks(text: string, lines = 12, width = 50): string[] {
	const chunks: string[] = [];
	let chunk = '';
	let used = 0;
	for (const paragraph of text.split('\n')) {
		let rest = paragraph;
		do {
			if (used >= lines) {
				chunks.push(chunk);
				chunk = '';
				used = 0;
			}
			const room = (lines - used) * width;
			let cut = rest.length;
			if (cut > room) {
				const space = rest.lastIndexOf(' ', room);
				cut = space > 0 ? space : room;
			}
			const piece = rest.slice(0, cut);
			rest = rest.slice(cut).replace(/^ /, '');
			chunk = used ? `${chunk}\n${piece}` : piece;
			used += Math.max(1, Math.ceil(piece.length / width));
		} while (rest);
	}
	chunks.push(chunk);
	return chunks.map((entry) => entry.trim()).filter(Boolean);
}

/**
 * The count of a card. The number comes first: the server's text is worded in the server's
 * language. A channel page has the text only, which is read and worded again; text that is not
 * a count is left as the server wrote it.
 */
function countLineOf(item: Loose, format: TvFormat): string {
	const count = countText(item);
	if (!count) return typeof item.viewCountText === 'string' ? item.viewCountText : '';
	// The exact number, where the list has it, beside what the text says it counts.
	const exact = typeof item.viewCount === 'number' && item.viewCount > 0 ? item.viewCount : 0;
	if (count.kind === 'none')
		return exact ? format.views(compactCount(exact, format)) : format.none();
	return format[count.kind](compactCount(exact || count.value, format));
}

/**
 * Invidious tags every subscription-feed item `shortVideo` (see filtering/shorts.ts), so the tag
 * alone would open a three-hour stream as a Short. A tagged item with no length (a search result,
 * the Shorts tab) is one; with a length, the length decides.
 */
function isShort(item: Loose): boolean {
	if (item.type !== 'shortVideo') return false;
	if (typeof item.lengthSeconds !== 'number') return true;
	return isShortItem(item as never);
}

/** A video, a history entry, a playlist entry, a playlist or a channel as one card. */
export function toItem(
	raw: unknown,
	now = Date.now(),
	progressSeconds = 0,
	format: TvFormat = activeFormat
): TvItem | undefined {
	const item = raw as Loose;
	if (!item || typeof item !== 'object') return undefined;

	if (item.type === 'channel') {
		return {
			kind: 'channel',
			id: String(item.authorId ?? ''),
			title: String(item.author ?? ''),
			meta:
				typeof item.subCount === 'number'
					? format.subscribers(compactCount(item.subCount, format))
					: '',
			stats: '',
			thumb: pickThumbnail(item.authorThumbnails as Img[], 240),
			duration: '',
			live: false,
			progress: 0,
			channelId: String(item.authorId ?? ''),
			channel: String(item.author ?? '')
		};
	}

	if (item.type === 'playlist') {
		const videos = typeof item.videoCount === 'number' ? format.videos(item.videoCount) : '';
		return {
			kind: 'playlist',
			id: String(item.playlistId ?? ''),
			title: String(item.title ?? ''),
			meta: [item.author, videos].filter(Boolean).join(' · '),
			stats: videos,
			thumb:
				typeof item.playlistThumbnail === 'string' && item.playlistThumbnail
					? item.playlistThumbnail
					: pickThumbnail(((item.videos as Loose[])?.[0]?.videoThumbnails as Img[]) ?? []),
			duration: '',
			live: false,
			progress: 0,
			channelId: String(item.authorId ?? ''),
			channel: String(item.author ?? '')
		};
	}

	if (typeof item.videoId !== 'string') return undefined;

	const length = typeof item.lengthSeconds === 'number' ? item.lengthSeconds : 0;
	const live = item.liveNow === true || item.type === 'stream';
	const history = item.type === 'historyVideo';
	const watched = history && typeof item.progress === 'number' ? item.progress : progressSeconds;
	const viewsLine = countLineOf(item, format);
	const published = history ? item.watched : item.published;
	const age =
		item.isUpcoming === true && typeof published === 'number' && published > 0
			? format.scheduled(published)
			: ageText(
					published instanceof Date ? published.getTime() / 1000 : published,
					item.publishedText,
					now,
					format
				);
	const shownViews = history ? '' : viewsLine;
	const stats = [shownViews, age].filter(Boolean).join(' · ');

	return {
		kind: 'video',
		id: item.videoId,
		title: String(item.title ?? ''),
		meta: [item.author, stats].filter(Boolean).join(' · '),
		stats,
		parts: { channel: String(item.author ?? ''), views: shownViews, age },
		short: isShort(item) ? true : undefined,
		historyEntry: history ? true : undefined,
		thumb: history ? String(item.thumbnail ?? '') : pickThumbnail(item.videoThumbnails as Img[]),
		duration: live ? '' : clockText(length),
		live,
		progress: length > 0 && watched > 0 ? Math.min(1, watched / length) : 0,
		channelId: String(item.authorId ?? ''),
		channel: String(item.author ?? '')
	};
}
