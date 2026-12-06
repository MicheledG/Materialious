// The rules of the ticketed media route, as pure functions so `node --test`
// can drive them: which upstream a ticket may reach, and how a manifest is
// rewritten to point a receiver's segments back at this server. The route adds
// the HTTP; nothing here imports SvelteKit, the browser or a server secret.

/** The id every ticketed file is published under; a ticket carries the video. */
export const PUBLISHED_VIDEO_ID = '_';

/**
 * True when `target` may be fetched for `videoId` from `instance`: the same
 * origin, `http(s)`, and a path segment that is the video id — or starts with
 * it, for `<id>.m3u8` — or an `id` parameter equal to it, the way Invidious
 * serves its files (`/api/manifest/dash/id/<id>`, `/latest_version?id=<id>`).
 * Anything else on the instance (a login page, a comment section, a camera) is
 * out of reach even with a valid ticket.
 */
export function isStreamOfVideo(target: URL, videoId: string, instance: URL): boolean {
	if (target.protocol !== 'http:' && target.protocol !== 'https:') return false;
	if (target.origin !== instance.origin) return false;
	return (
		target.pathname.split('/').some((segment) => segmentName(segment) === videoId) ||
		target.searchParams.getAll('id').includes(videoId)
	);
}

/** A path segment's id: the segment itself, or the part before its extension. */
function segmentName(segment: string): string {
	return segment.replace(/\.[a-z0-9]+$/i, '');
}

const BASE_URL = /<BaseURL>([^<]*)<\/BaseURL>/g;

/**
 * Points a manifest's `<BaseURL>` elements at ticketed URLs, so a receiver
 * asks this server for each segment. Relative values are resolved against the
 * manifest's own URL; absolute ones on the instance are rewritten too, and
 * ones on another host are left for the receiver to fetch itself. `ticket` is
 * a media-scoped ticket for `videoId`; `origin` is this server.
 */
export function rewriteManifestUrls(
	manifest: string,
	manifestUrl: URL,
	instance: URL,
	origin: string,
	ticket: string,
	videoId: string
): string {
	return manifest.replace(BASE_URL, (_, value: string) => {
		let target: URL;
		try {
			target = new URL(value.trim(), manifestUrl);
		} catch {
			return `<BaseURL>${value}</BaseURL>`;
		}
		if (!isStreamOfVideo(target, videoId, instance)) return `<BaseURL>${value}</BaseURL>`;

		const ticketed = new URL(
			`/api/castMedia/media/${PUBLISHED_VIDEO_ID}/${encodeURIComponent(ticket)}`,
			origin
		);
		ticketed.searchParams.set('u', target.href);
		ticketed.searchParams.set('o', instance.origin);
		return `<BaseURL>${ticketed.href}</BaseURL>`;
	});
}
