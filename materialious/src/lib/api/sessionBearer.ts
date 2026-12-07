// The Materialious session, sent as a bearer token to requests that reach the
// backend's own origin.
//
// A deployment can put an nginx gate in front of the instance that answers
// `/api/v1/*` and `/api/manifest/*` only to a signed-in user, checked from the
// request's cookie or `Authorization` header. A browser keeps the session
// cookie; the Android app's WebView does not, and its Invidious requests carry
// no Materialious credentials at all. These requests are sent as
// `Authorization: Bearer <token>` instead, but only to the origin of the
// configured backend: an Invidious instance on another host never sees the
// token. The rule is pure so it can be tested with plain `node --test`; the
// store reads live in `invidious/request.ts`.

export interface SessionBearerInput {
	/** The configured Materialious backend, if any. */
	backend?: string | null;
	/** The token of the signed-in Materialious account, if any. */
	token?: string | null;
	/** The platforms that cannot rely on the session cookie. */
	allowBearer: boolean;
}

/** The `Authorization` header value for this input, or `undefined` for none. */
export function sessionBearerValue(input: SessionBearerInput): string | undefined {
	if (!input.allowBearer) return undefined;
	if (!input.backend || !input.token) return undefined;
	return `Bearer ${input.token}`;
}

/**
 * The `Authorization` header a request to `url` must carry, or `undefined`
 * when it goes anywhere but the backend's origin. A relative or unparsable
 * address is not the backend's origin, so it gets no token.
 */
export function sessionBearerForUrl(
	url: string | URL | null | undefined,
	input: SessionBearerInput
): string | undefined {
	const value = sessionBearerValue(input);
	if (!value || !url) return undefined;
	if (!sameOrigin(url, input.backend)) return undefined;
	return value;
}

/** True when `url` is on the same origin as `backend`. */
export function sameOrigin(
	url: string | URL | null | undefined,
	backend: string | null | undefined
): boolean {
	if (!url || !backend) return false;
	const origin = originOf(url);
	return origin !== undefined && origin === originOf(backend);
}

function originOf(url: string | URL): string | undefined {
	try {
		const origin = new URL(url.toString()).origin;
		return origin === 'null' ? undefined : origin;
	} catch {
		return undefined;
	}
}

/**
 * `headers` with the session's `Authorization` added when `url` is on the
 * backend's origin. An `Authorization` the caller already set is kept: the
 * Invidious sign-in paths send their own SID that way.
 */
export function withSessionBearer(
	headers: HeadersInit | undefined,
	url: string | URL | null | undefined,
	input: SessionBearerInput
): HeadersInit | undefined {
	const value = sessionBearerForUrl(url, input);
	if (!value) return headers;
	if (headers instanceof Headers) {
		const out = new Headers(headers);
		if (!out.has('authorization')) out.set('Authorization', value);
		return out;
	}
	const record: Record<string, string> = {};
	for (const [key, headerValue] of headersEntries(headers)) record[key] = headerValue;
	if (!Object.keys(record).some((key) => key.toLowerCase() === 'authorization')) {
		record.Authorization = value;
	}
	return record;
}

function headersEntries(headers: HeadersInit | undefined): [string, string][] {
	if (!headers) return [];
	if (headers instanceof Headers) return [...headers.entries()];
	if (Array.isArray(headers)) {
		return headers.map(([key, value]) => [key, String(value)]);
	}
	return Object.entries(headers);
}

/**
 * Whether a failed probe answered 401 or 403. For a server an instance is
 * reachable, it merely wants a sign-in: the first-run check must accept it, or
 * a gated deployment can never be configured.
 */
export function isReachableUnauthorized(status: number): boolean {
	return status === 401 || status === 403;
}
