// The page's session for the on-device runtime, kept free of sockets and clocks
// so it can be tested with plain `node --test` (test/android-proxy-session.test.ts).
//
// It holds two things, both in memory only:
//
// - the proxy token. The page generates it once, persists it and sends it when
//   the runtime starts. The native side can start the Node runtime again — after
//   the process is trimmed in the background, or when the runtime is restarted
//   under a live WebView — and the new process starts out without a token: every
//   proxied request (media segments included) is then answered 401 for the rest
//   of the page's life. The runtime asks the page with `proxy-session-required`,
//   and the page answers with `refresh-proxy-session` and the token it holds.
//
// - the signed-in backend and its bearer, for requests the page cannot sign on
//   its own (the HTTP-only filter, a native element's own fetch). It is only
//   ever attached to the backend's own origin, and never logged.

/** The event the page answers with its persisted proxy session. */
const SESSION_REQUIRED_EVENT = 'proxy-session-required';

/** The event the page sends the token with, answering `SESSION_REQUIRED_EVENT`. */
const SESSION_REFRESH_EVENT = 'refresh-proxy-session';

/** The shortest token the page generates (43 base64url characters). */
const MIN_TOKEN_LENGTH = 40;

/** The header a caller sends the proxy token in. */
const PROXY_TOKEN_HEADER = 'x-materialious-session';

/** The bridge events that carry a session to the runtime. */
const BRIDGE_EVENTS = {
	proxySession: 'set-proxy-session',
	refresh: SESSION_REFRESH_EVENT,
	materialiousSession: 'set-materialious-session',
	ready: 'proxy-session-ready'
};

/** The last resort when the bridge is gone and the token is not known yet. */
const SESSION_HANDSHAKE_WAIT_MS = 3_000;

function originOf(url) {
	try {
		return new URL(url).origin;
	} catch {
		return null;
	}
}

/**
 * The session bearer a request for `url` must carry, or null: only when the
 * URL is on the signed-in backend's own origin. It is never sent anywhere else.
 */
function sessionAuthorizationFor(url, origin, token) {
	if (!token || !origin) return null;
	if (originOf(url) !== origin) return null;
	return `Bearer ${token}`;
}

/**
 * The page's runtime session: the proxy token, the signed-in Materialious
 * backend and the bearer the runtime may attach to its origin.
 */
class ProxySession {
	constructor({ now = () => Date.now(), askIntervalMs = 3_000 } = {}) {
		this.now = now;
		this.askIntervalMs = askIntervalMs;
		this.token = null;
		this.origin = null;
		this.originToken = null;
		this.lastAskAt = -Infinity;
		this.askCount = 0;
	}

	hasToken() {
		return typeof this.token === 'string' && this.token.length >= MIN_TOKEN_LENGTH;
	}

	/** Records a `set-proxy-session` handshake. A token too short to be one is ignored. */
	accept(token) {
		if (typeof token !== 'string' || token.length < MIN_TOKEN_LENGTH) return false;
		this.token = token;
		return true;
	}

	/** Whether `supplied` is this session's token. */
	matches(supplied) {
		return typeof supplied === 'string' && this.hasToken() && supplied === this.token;
	}

	/**
	 * The signed-in backend whose requests carry the page's session bearer,
	 * and the bearer itself. Both are reset together: a sign-in to another
	 * backend never leaves the previous one's token behind.
	 */
	setMaterialiousSession(backend, token) {
		const origin = originOf(backend);
		this.origin = origin;
		this.originToken = origin && typeof token === 'string' && token.length > 0 ? token : null;
	}

	/**
	 * The `Authorization` a request for `url` must carry, or null: only for the
	 * signed-in backend's own origin, so the token never goes anywhere else.
	 */
	authorizationFor(url) {
		return sessionAuthorizationFor(url, this.origin, this.originToken);
	}

	/**
	 * Whether the runtime may ask the page for the session now, recording the
	 * ask when it may. A token lasts for the runtime's whole life, so asks are
	 * rare; the interval keeps a request whose page cannot answer (a reload in
	 * progress, a page that went away) from turning into a message flood.
	 */
	canAskForSession() {
		const now = this.now();
		if (now - this.lastAskAt < this.askIntervalMs) return false;
		this.lastAskAt = now;
		this.askCount++;
		return true;
	}
}

module.exports = {
	BRIDGE_EVENTS,
	MIN_TOKEN_LENGTH,
	PROXY_TOKEN_HEADER,
	ProxySession,
	SESSION_HANDSHAKE_WAIT_MS,
	SESSION_REFRESH_EVENT,
	SESSION_REQUIRED_EVENT,
	originOf,
	sessionAuthorizationFor
};
