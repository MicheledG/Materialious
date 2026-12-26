// Turns a YouTube link, or text that contains one, into the page that shows it.
// Shared by the PWA Web Share Target and the `?yt=` entry of the same route.

export type SharedTarget =
	| { kind: 'video'; id: string; time?: number; playlist?: string; short?: true }
	| { kind: 'playlist'; id: string }
	| { kind: 'channel'; id: string }
	| { kind: 'handle'; handle: string };

const YOUTUBE_URL =
	/(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\/[^\s<>"']*/i;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{10,}$/;
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;

/** First YouTube URL found in the given strings (a URL, or free text around one). */
export function extractYouTubeUrl(...candidates: (string | null | undefined)[]): string | null {
	for (const candidate of candidates) {
		const match = candidate?.match(YOUTUBE_URL);
		if (match) return match[0].replace(/[).,;!?]+$/, '');
	}
	return null;
}

/** Seconds from `90`, `90s` or `1h2m3s`; undefined when absent or not a time. */
export function parseTime(raw: string | null): number | undefined {
	if (!raw) return undefined;
	if (/^\d+$/.test(raw)) return Number(raw) || undefined;
	const m = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
	if (!m || !(m[1] || m[2] || m[3])) return undefined;
	const seconds = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
	return seconds || undefined;
}

export function parseYouTubeTarget(raw: string): SharedTarget | null {
	let url: URL;
	try {
		url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
	} catch {
		return null;
	}

	const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
	const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
	const list = url.searchParams.get('list');
	const playlist = list && PLAYLIST_ID.test(list) ? list : undefined;
	const time = parseTime(url.searchParams.get('t') ?? url.searchParams.get('start'));

	const video = (id: string | undefined): SharedTarget | null =>
		id && id !== 'videoseries' && VIDEO_ID.test(id) ? { kind: 'video', id, time, playlist } : null;

	if (host === 'youtu.be') return video(parts[0]);
	if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;

	const [first, second] = parts;
	switch (first) {
		case 'watch':
			return video(url.searchParams.get('v') ?? undefined) ?? playlistTarget(playlist);
		case 'shorts': {
			const short = video(second);
			return short ? ({ ...short, short: true } as SharedTarget) : playlistTarget(playlist);
		}
		case 'live':
		case 'embed':
		case 'v':
			// /embed/videoseries?list=… is a playlist, not a video.
			return video(second) ?? playlistTarget(playlist);
		case 'playlist':
			return playlistTarget(playlist);
		case 'channel':
			return second && CHANNEL_ID.test(second) ? { kind: 'channel', id: second } : null;
		default:
			if (first?.startsWith('@') && first.length > 1) return { kind: 'handle', handle: first };
			return null;
	}
}

function playlistTarget(id: string | undefined): SharedTarget | null {
	return id ? { kind: 'playlist', id } : null;
}

/** The app path for a target; `resolve` is SvelteKit's, passed in so tests need no framework. */
export function targetPath(
	target: SharedTarget,
	paths: {
		watch: (id: string) => string;
		/** Left out when Shorts are hidden: a link to one opens as an ordinary video. */
		short?: (id: string) => string;
		playlist: (id: string) => string;
		channel: (id: string) => string;
	}
): string {
	switch (target.kind) {
		case 'video': {
			if (target.short && paths.short) return paths.short(target.id);
			const params = new URLSearchParams();
			if (target.playlist) params.set('playlist', target.playlist);
			if (target.time) params.set('time', String(target.time));
			const query = params.toString();
			return `${paths.watch(target.id)}${query ? `?${query}` : ''}`;
		}
		case 'playlist':
			return paths.playlist(target.id);
		case 'channel':
			return paths.channel(target.id);
		case 'handle':
			return `/${encodeURIComponent(target.handle).replace(/^%40/, '@')}`;
	}
}
