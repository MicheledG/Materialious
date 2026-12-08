// HTTP server for the Android app's on-device Node.js runtime. Checks the
// Materialious session token and routes requests to the handlers.

const http = require('http');
const os = require('os');
const path = require('path');
const { createDispatchers } = require('./dispatcher');
const { setCorsHeaders, USER_AGENT } = require('./httpUtils');
const { createProxyHandler } = require('./handlers/proxy');
const { createUndiciFetch, createPoTokenHandler } = require('./handlers/poToken');
const { createDownloadHandler } = require('./handlers/download');
const {
	BRIDGE_EVENTS,
	PROXY_TOKEN_HEADER,
	ProxySession,
	SESSION_HANDSHAKE_WAIT_MS,
	SESSION_REQUIRED_EVENT
} = require('./session');

const PORT = 3000;
// Native launch configuration may opt in for development; never changed by HTTP requests.
const envAllowsInsecureTls = process.env.MATERIALIOUS_ALLOW_INSECURE_TLS === 'true';
const dispatchers = createDispatchers({ envAllowsInsecureTls });
// The page's session (session.js): its proxy token and the signed-in backend.
const proxySession = new ProxySession({ now: () => Date.now(), askIntervalMs: 3_000 });
// Asking the page for the session again is repeated here so the request
// handler can post over the bridge; without a bridge there is nobody to ask.
let askForSession = () => {};
// Writable app storage for downloads; the temp fallback is only used outside the app.
let dataDir = path.join(os.tmpdir(), 'materialious-android');

// TLS exceptions arrive through the Capacitor native bridge, never over HTTP.
try {
	const { app, channel } = require('bridge');
	dataDir = app.datadir();
	channel.on('set-insecure-tls', (isAllowed) => {
		dispatchers.setAllowInsecureTls(isAllowed);
	});
	channel.on(BRIDGE_EVENTS.proxySession, (token, requestId, allowInsecureTls) => {
		if (!proxySession.accept(token)) return;
		// Applied before acknowledging so no proxied request can race the persisted TLS setting.
		if (typeof allowInsecureTls === 'boolean') {
			dispatchers.setAllowInsecureTls(allowInsecureTls);
		}
		channel.post(BRIDGE_EVENTS.ready, requestId);
	});
	// The page answers an ask at any time, so accepting one is the same as
	// accepting the launch handshake.
	channel.on(BRIDGE_EVENTS.refresh, (token) => {
		proxySession.accept(token);
	});
	// The backend whose requests carry the page's session bearer. Both the
	// origin and the token are replaced or cleared together.
	channel.on(BRIDGE_EVENTS.materialiousSession, (backend, token) => {
		proxySession.setMaterialiousSession(backend, token);
	});
	// The page persists the proxy token and sends it at startup. A runtime
	// started after that startup handshake (the process trimmed in the
	// background, the runtime restarted under a live page) has no token, and
	// every proxied request would be refused for the rest of the page's life:
	// ask the page to send it again.
	askForSession = () => {
		if (!proxySession.canAskForSession()) return;
		try {
			channel.post(SESSION_REQUIRED_EVENT, null);
		} catch {
			// The bridge is gone; the next request asks again.
		}
	};
} catch (err) {
	console.warn('Capacitor bridge unavailable; TLS verification remains enabled.');
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Waits, bounded, for the page to restore a session the runtime has lost. */
async function waitForSession() {
	const until = Date.now() + SESSION_HANDSHAKE_WAIT_MS;
	while (!proxySession.hasToken() && Date.now() < until) await sleep(50);
	return proxySession.hasToken();
}

function hasValidSession(req) {
	return proxySession.matches(req.headers[PROXY_TOKEN_HEADER]);
}

const handleProxyRequest = createProxyHandler({
	getDispatcher: dispatchers.getDispatcher,
	proxySession
});

// Android mints PoTokens here, not in the WebView (see handlers/poToken.js).
const handlePoTokenRequest = createPoTokenHandler({
	fetchFn: createUndiciFetch({ getDispatcher: dispatchers.getDispatcher, userAgent: USER_AGENT })
});

// Videos are downloaded and merged here, never through a Materialious backend.
const handleDownloadRequest = createDownloadHandler({ dataDir });

const server = http.createServer(async (req, res) => {
	setCorsHeaders(res);

	if (req.method === 'OPTIONS') {
		res.writeHead(204);
		return res.end();
	}
	if (req.method === 'GET' && req.url === '/check-nodejs') {
		res.writeHead(200);
		return res.end();
	}

	if (!hasValidSession(req)) {
		// The handshake the page answers with is asynchronous, and the page it
		// goes through may itself be reloading: ask it for the session and give
		// the answer a moment, whatever the request carried.
		askForSession();
		await waitForSession();
		if (!hasValidSession(req)) {
			res.writeHead(401, { 'Content-Type': 'text/plain' });
			return res.end('Unauthorized Materialious session');
		}
	}

	if (req.method === 'POST' && req.url === '/po-token') {
		return void handlePoTokenRequest(req, res);
	}
	if (req.url === '/download' || req.url.startsWith('/download/')) {
		return void handleDownloadRequest(req, res);
	}
	void handleProxyRequest(req, res).catch((err) => {
		console.error('Proxy handler error:', err.message);
		if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
		res.end('Proxy error');
	});
});

server.listen(PORT, '127.0.0.1', () => {
	console.log(`Proxy server running at http://127.0.0.1:${PORT}`);
});

function shutdown() {
	dispatchers.destroy();
	server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
