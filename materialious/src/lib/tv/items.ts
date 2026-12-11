// What a card on the TV shows, read from the shapes the API returns. Pure, so it
// runs under `node --test`.

type Img = { url: string; width: number; height: number };

export type TvItem = {
	kind: 'video' | 'channel' | 'playlist';
	id: string;
	title: string;
	/** The line under the title: channel, views, age. */
	meta: string;
	thumb: string;
	/** "12:41", or empty for a live stream or a channel. */
	duration: string;
	live: boolean;
	/** How much was watched, 0 to 1. */
	progress: number;
	channelId: string;
	channel: string;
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

type Loose = Record<string, unknown>;

function ageText(published: unknown, publishedText: unknown, now: number): string {
	if (typeof publishedText === 'string' && publishedText) return publishedText;
	const seconds =
		typeof published === 'number' ? published : typeof published === 'string' ? Date.parse(published) / 1000 : 0;
	if (!seconds || !Number.isFinite(seconds)) return '';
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

export function compactCount(value: number): string {
	if (value >= 1e9) return `${(value / 1e9).toFixed(1).replace('.0', '')}B`;
	if (value >= 1e6) return `${(value / 1e6).toFixed(1).replace('.0', '')}M`;
	if (value >= 1e3) return `${(value / 1e3).toFixed(1).replace('.0', '')}K`;
	return `${value}`;
}

/** A video, a history entry, a playlist entry, a playlist or a channel as one card. */
export function toItem(raw: unknown, now = Date.now(), progressSeconds = 0): TvItem | undefined {
	const item = raw as Loose;
	if (!item || typeof item !== 'object') return undefined;

	if (item.type === 'channel') {
		return {
			kind: 'channel',
			id: String(item.authorId ?? ''),
			title: String(item.author ?? ''),
			meta: typeof item.subCount === 'number' ? compactCount(item.subCount) : '',
			thumb: pickThumbnail(item.authorThumbnails as Img[], 240),
			duration: '',
			live: false,
			progress: 0,
			channelId: String(item.authorId ?? ''),
			channel: String(item.author ?? '')
		};
	}

	if (item.type === 'playlist') {
		const videos = typeof item.videoCount === 'number' ? `${item.videoCount} videos` : '';
		return {
			kind: 'playlist',
			id: String(item.playlistId ?? ''),
			title: String(item.title ?? ''),
			meta: [item.author, videos].filter(Boolean).join(' · '),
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
	const views =
		typeof item.viewCountText === 'string' && item.viewCountText
			? item.viewCountText
			: typeof item.viewCount === 'number' && item.viewCount > 0
				? `${compactCount(item.viewCount)} views`
				: '';
	const published = history ? item.watched : item.published;
	const age = ageText(
		published instanceof Date ? published.getTime() / 1000 : published,
		item.publishedText,
		now
	);

	return {
		kind: 'video',
		id: item.videoId,
		title: String(item.title ?? ''),
		meta: [item.author, history ? '' : views, age].filter(Boolean).join(' · '),
		thumb: history
			? String(item.thumbnail ?? '')
			: pickThumbnail(item.videoThumbnails as Img[]),
		duration: live ? '' : clockText(length),
		live,
		progress: length > 0 && watched > 0 ? Math.min(1, watched / length) : 0,
		channelId: String(item.authorId ?? ''),
		channel: String(item.author ?? '')
	};
}
