// The rules of the ticketed media route, as pure functions so `node --test`
// can drive them: which upstream a ticket may reach, and how a manifest is
// rewritten to point a receiver's segments back at this server. The route adds
// the HTTP and turns a refusal into one answer; nothing here imports SvelteKit,
// the browser or a server secret.

export type TicketScope = 'media' | 'manifest';

/**
 * A cast fetches metadata and streams for an instance the client already
 * plays from, and that instance is where the stream lives. It is fixed for
 * the media tickets the server mints and carries no ticket, so pinning it to
 * the one the client asked for means an allow-list: every origin a ticket may
 * reach, never an attacker-chosen one. Pass the configured instances into
 * `castUpstreamAllows`.
 */
export interface CastUpstreamPolicy {
	/** The configured Invidious and companion instance origins, as `URL.origin`. */
	instances: string[];
	/** Why this server writes manifest URLs as absolute ones for its streams. */
	instanceOrigin?: string;
}

/**
 * The instances cast media may come from: the Invidious instance and the
 * companion the operator configured for this deployment. They are the
 * instance URLs the app itself is pointed at (`PUBLIC_DEFAULT_*_INSTANCE`);
 * the client's local choice is deliberately not consulted, because every user
 * reaches the same server and the server would then fetch whatever any of
 * them named.
 */
export function castUpstreamAllows(
	urls: readonly (string | undefined | null)[]
): CastUpstreamPolicy {
	const instances = urls
		.map((url) => {
			if (!url) return undefined;
			try {
				return new URL(url).origin;
			} catch {
				return undefined;
			}
		})
		.filter((origin): origin is string => origin !== undefined);

	return { instances };
}

/**
 * True when `origin` (a ticket's `o`, or an instance origin) is one this
 * server is configured for. Parsed as a URL and compared by origin, so
 * `http://example.org` never matches `https://example.org` nor another port.
 * Loopback and private hosts are refused as well, whatever the configuration
 * says: a ticket must never reach the server's own network, not even through
 * a misconfigured instance URL.
 */
export function isAllowedCastOrigin(
	policy: CastUpstreamPolicy,
	origin: string | undefined
): boolean {
	if (!origin) return false;
	let parsed: URL;
	try {
		parsed = new URL(origin);
	} catch {
		return false;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
	// Credentials in a URL never address a configured instance.
	if (parsed.username || parsed.password) return false;
	if (isInternalHost(parsed.hostname)) return false;
	return policy.instances.includes(parsed.origin);
}

/** The instance a ticketed request may reach: the origin in `o`, if allowed. */
export function castInstance(policy: CastUpstreamPolicy, origin: string | undefined): URL | null {
	if (!isAllowedCastOrigin(policy, origin)) return null;
	return new URL(origin as string);
}

/** True for a host that resolves inside the server's own network. */
export function isInternalHost(hostname: string): boolean {
	const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');

	// IPv6 literals: loopback, unspecified, unique-local, link-local, mapped IPv4.
	if (host.includes(':')) {
		if (host === '::1' || host === '::') return true;
		if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
		if (/^fe[89ab][0-9a-f]:/.test(host)) return true;
		return /^::ffff:/.test(host);
	}

	if (host === 'localhost' || host.endsWith('.localhost')) return true;
	// Hostnames without a dot are private names (intranet, docker services).
	if (!host.includes('.') && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) return true;

	const parts = host.split('.');
	if (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part))) {
		const [a, b] = parts.map(Number);
		return (
			a === 0 ||
			a === 10 ||
			a === 127 || // loopback
			(a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
			(a === 169 && b === 254) || // link-local, cloud metadata
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			a >= 224 // multicast, reserved, broadcast
		);
	}

	// A last label that is not alphabetic is not a public TLD (an IPv4 in
	// decimal or hex shorthand arrives here), so the host is not a public name.
	const last = parts[parts.length - 1];
	return !/^[a-z]{2,}$/i.test(last);
}

/**
 * The id a path segment names, if it names one: the segment itself, or the
 * part before its extension (`<id>.m3u8`). Empty when it names none.
 */
export function segmentVideoId(segment: string): string | null {
	const id = segment.replace(/\.[a-z0-9]+$/i, '');
	return id.length > 0 ? id : null;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The pattern Invidious serves a video's DASH or HLS manifest at. */
const MANIFEST_PATH = /^\/api\/manifest\/(?:dash|hls[a-z_]*)\/id\/([^/]+)$/;

/**
 * The video id a manifest URL is the manifest of, on `instance`: Invidious'
 * `/api/manifest/dash/id/<id>` or `/api/manifest/hls_variant/id/<id>`, and
 * nothing else — not another endpoint, not another host, not another port.
 */
export function manifestVideoId(target: URL, instance: URL): string | null {
	if (target.protocol !== 'http:' && target.protocol !== 'https:') return null;
	if (target.origin !== instance.origin) return null;
	if (target.username || target.password) return null;
	const match = MANIFEST_PATH.exec(target.pathname);
	if (!match) return null;
	const id = segmentVideoId(decodeURIComponent(match[1]));
	return id && VIDEO_ID.test(id) ? id : null;
}

const MANIFEST_FILENAME = /\.(mpd|m3u8)$/i;

/**
 * The video a media URL belongs to on `instance`, or `null`: either its path
 * names a connector and then the video, if that is the video
 * (`/videoplayback/<id>/…`, `/latest_version/<id>`, or
 * `/api/manifest/…/id/<id>[/<file>]`), or an `id` parameter equals it
 * (`/latest_version?id=<id>`). Invidious' own paths use one of these
 * connectors; anything else on the instance names no video. The path form
 * takes precedence, so an `id` query cannot override a path that names
 * another video.
 */
export function mediaVideoId(target: URL, instance: URL): string | null {
	if (target.protocol !== 'http:' && target.protocol !== 'https:') return null;
	if (target.origin !== instance.origin) return null;
	if (target.username || target.password) return null;

	const segments = target.pathname.split('/');
	const connector = segments.findIndex((segment, index) => {
		if (index === 0) return false;
		const name = segment.toLowerCase();
		if (name === 'videoplayback') return segments.length > index + 1;
		if (name === 'id')
			return segments[index - 1].toLowerCase() !== 'manifest' && segments.length > index + 1;
		return false;
	});
	if (connector >= 0) {
		const id = segmentVideoId(segments[connector + 1]);
		return id && VIDEO_ID.test(id) ? id : null;
	}

	const fromQuery = target.searchParams.getAll('id').find((id) => VIDEO_ID.test(id));
	return fromQuery ?? null;
}

/** True when a media URL is itself a manifest (a `.mpd` or `.m3u8` file). */
export function looksLikeManifest(target: URL): boolean {
	return MANIFEST_FILENAME.test(target.pathname);
}

export interface CastRequest {
	scope: TicketScope;
	/** The video the ticket names. */
	ticketVideoId: string;
	/** The URL the client asked the server to fetch. */
	target: URL;
	/** The instance the client says the URL belongs to. */
	instance: URL;
	/** True when a media request may stand in for a manifest, for redirects. */
	allowManifests: boolean;
}

/**
 * The whole check a ticketed request goes through once its ticket has been
 * verified: the target must be on the named instance, and it must be a file of
 * exactly the video the ticket names. A manifest scope may only ask for that
 * video's manifest endpoint; a media scope for one of its files — a manifest
 * URL is allowed there only where a redirect may have turned it into one.
 */
export function checkCastRequest(request: CastRequest): boolean {
	const { target, instance, ticketVideoId, scope, allowManifests } = request;

	if (scope === 'manifest') {
		return manifestVideoId(target, instance) === ticketVideoId;
	}

	// A manifest URL under a segment path belongs to the path's video, not to
	// the manifest it happens to be: only its endpoint is a manifest.
	const isManifestUrl = manifestVideoId(target, instance) !== null;
	if (!allowManifests && (isManifestUrl || looksLikeManifest(target))) return false;
	return mediaVideoId(target, instance) === ticketVideoId;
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
		if (mediaVideoId(target, instance) !== videoId) return `<BaseURL>${value}</BaseURL>`;

		const ticketed = new URL(
			`/api/castMedia/media/${encodeURIComponent(videoId)}/${encodeURIComponent(ticket)}`,
			origin
		);
		ticketed.searchParams.set('u', target.href);
		ticketed.searchParams.set('o', instance.origin);
		return `<BaseURL>${ticketed.href}</BaseURL>`;
	});
}
