// What a YouTube (or Invidious) address says: the video, where to start and the playlist.

export type YouTubeLink = { videoId: string; time?: number; list?: string; short?: true };

/** Seconds from `90`, `90s`, `1m30s` or `1h2m3s`. */
export function parseTimeParam(value: string | null | undefined): number | undefined {
	const text = value?.trim();
	if (!text) return undefined;
	const units = text.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
	if (units)
		return Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0);
	const seconds = Number(text);
	return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

const HOSTS = /^(?:(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com|youtu\.be)(?=[/?]|$)/i;

export function parseYouTubeLink(value: string): YouTubeLink | null {
	const text = value.trim();
	let url: URL;
	try {
		// A pasted address often lacks its scheme; anything else is read against a placeholder.
		url = new URL(HOSTS.test(text) ? `https://${text}` : text, 'http://relative.invalid');
	} catch {
		return null;
	}
	const [, first, second] = url.pathname.split('/');
	const youtube = HOSTS.test(url.hostname);
	let videoId: string | null | undefined = url.searchParams.get('v');
	if (url.hostname === 'youtu.be') videoId = first;
	else if (!videoId && youtube && ['shorts', 'live', 'embed'].includes(first)) videoId = second;
	if (!videoId) return null;
	const short = youtube && first === 'shorts';

	// The `?` of a time is sometimes pasted a second time, inside the id.
	const [id, extra] = videoId.split('?', 2);
	const time = parseTimeParam(
		url.searchParams.get('t') ??
			url.searchParams.get('start') ??
			url.searchParams.get('time') ??
			new URLSearchParams(extra).get('t')
	);
	const list = url.searchParams.get('list');
	return {
		videoId: id,
		...(time !== undefined && { time }),
		...(list && { list }),
		...(short && { short })
	};
}

/**
 * The second a comment's link jumps to in `videoId`: its own timestamps, or an address of this
 * very video with a time. Null for every other link, which keeps its destination.
 */
export function commentTimestamp(
	href: string,
	onClick: string | null,
	videoId: string
): number | null {
	const link = parseYouTubeLink(href);
	if (onClick === 'jump_to_time') return link?.time ?? 0;
	return link?.videoId === videoId && link.time !== undefined ? link.time : null;
}
