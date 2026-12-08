// CORS proxy for the app: `/<url>` forwards the request to <url>, so the
// WebView can reach YouTube and Invidious without browser CORS limits. The
// caller must already have checked the Materialious session token.
//
// A request the page cannot sign on its own (the HTTP-only filter, a native
// element's own fetch) gets the signed-in backend's session bearer here, when
// it carries no Authorization or Cookie of its own and only for the backend's
// own origin (session.js supplies both rules); the bearer is decided again for
// every redirect hop.

const { pipeline } = require('stream/promises');
const { request } = require('undici');
const { USER_AGENT, sendCorsResponse } = require('../httpUtils');
const { PROXY_TOKEN_HEADER } = require('../session');

const MAX_REDIRECTS = 10;
const MAX_BUFFERED_RESPONSE_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30000;

// Hop-by-hop headers belong to a single connection; undici rejects most of them.
const HOP_BY_HOP_HEADERS = [
	'connection',
	'keep-alive',
	'proxy-connection',
	'transfer-encoding',
	'upgrade',
	'expect',
	'te',
	'trailer',
	'host'
];
const STRIPPED_REQUEST_HEADERS = [
	...HOP_BY_HOP_HEADERS,
	PROXY_TOKEN_HEADER,
	'__redirect',
	'__custom_return',
	'__sid_auth',
	'referer',
	'x-forwarded-for',
	'x-requested-with',
	'sec-ch-ua-mobile',
	'sec-ch-ua',
	'sec-ch-ua-platform'
];
const CREDENTIAL_HEADERS = ['authorization', 'cookie', 'proxy-authorization'];

function buildUpstreamHeaders(clientHeaders, returnResponseAsJson) {
	const headers = { ...clientHeaders };
	if (clientHeaders.__sid_auth) {
		headers.cookie = clientHeaders.__sid_auth;
		delete headers.authorization;
	}
	for (const key of STRIPPED_REQUEST_HEADERS) delete headers[key];
	headers['user-agent'] = USER_AGENT;
	if (returnResponseAsJson) headers['accept-encoding'] = 'identity';
	return headers;
}

function withoutHopByHop(headers) {
	const out = { ...headers };
	for (const key of HOP_BY_HOP_HEADERS) delete out[key];
	return out;
}

async function readLimited(body, limit) {
	const chunks = [];
	let size = 0;
	for await (const chunk of body) {
		size += chunk.length;
		if (size > limit) {
			body.destroy();
			throw new Error('Login response exceeds size limit');
		}
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

/**
 * A readable reason for a failed upstream request. undici wraps connect
 * failures in an AggregateError (every address tried) or a TypeError whose own
 * message is empty or just "fetch failed"; the code and cause carry the reason.
 */
function describeError(err) {
	const parts = [];
	const add = (e) => {
		if (!e) return;
		const text = [e.code, e.message].filter(Boolean).join(' ');
		if (text && !parts.includes(text)) parts.push(text);
	};
	add(err);
	add(err?.cause);
	for (const inner of err?.errors ?? err?.cause?.errors ?? []) add(inner);
	return parts.join(': ') || err?.name || 'Unknown error';
}

/** Parses the target from `/<url>`; a missing scheme means http. */
function parseTargetUrl(reqUrl) {
	let targetUrl = reqUrl.slice(1);
	if (!targetUrl.startsWith('http')) {
		targetUrl = 'http://' + targetUrl;
	}
	return new URL(targetUrl);
}

async function proxyRequest(clientReq, clientRes, targetUrl, getDispatcher, proxySession) {
	const redirectAllowed = clientReq.headers.__redirect !== 'manual';
	const returnHeadersAsJson = clientReq.headers.__custom_return === 'json-headers';
	const returnResponseAsJson = clientReq.headers.__custom_return === 'json-response';
	// Media range requests can idle for long stretches while the player buffers.
	const timeout = clientReq.headers.range ? 0 : REQUEST_TIMEOUT_MS;

	const abort = new AbortController();
	clientRes.on('close', () => {
		if (!clientRes.writableEnded) abort.abort();
	});

	const headers = buildUpstreamHeaders(clientReq.headers, returnResponseAsJson);
	let method = clientReq.method;
	// The client body is streamed through once and can never be replayed.
	let body = method === 'GET' || method === 'HEAD' ? null : clientReq;
	// Whether the upstream refuses reads the page's session was not sent for.
	const isRead = method === 'GET' || method === 'HEAD';
	let signedByProxy = false;
	let url = targetUrl;

	try {
		for (let redirectCount = 0; ; redirectCount++) {
			headers.origin = url.origin;
			// Requests the page cannot sign on its own (the HTTP-only filter, a
			// native element's own fetch) get the session here, for the
			// backend's origin only.
			signedByProxy = false;
			if (!headers.authorization && !headers.cookie) {
				const authorization = proxySession?.authorizationFor(url);
				if (authorization) {
					headers.authorization = authorization;
					signedByProxy = true;
				}
			}
			const upstream = await request(url, {
				method,
				headers,
				body,
				dispatcher: getDispatcher(),
				signal: abort.signal,
				headersTimeout: timeout,
				bodyTimeout: timeout
			});
			const status = upstream.statusCode;
			const location = upstream.headers.location;

			if (redirectAllowed && status >= 300 && status < 400 && location) {
				await upstream.body.dump();
				if (redirectCount >= MAX_REDIRECTS) {
					clientRes.writeHead(508, { 'Content-Type': 'text/plain' });
					return clientRes.end('Too many redirects');
				}
				const rewriteToGet =
					(status === 303 && method !== 'HEAD') ||
					((status === 301 || status === 302) && method === 'POST');
				if (body !== null && !rewriteToGet) {
					clientRes.writeHead(502, { 'Content-Type': 'text/plain' });
					return clientRes.end('Cannot replay streamed request body across redirect');
				}
				const nextUrl = new URL(location, url);
				if (nextUrl.origin !== url.origin) {
					for (const key of CREDENTIAL_HEADERS) delete headers[key];
				}
				if (rewriteToGet) {
					method = 'GET';
					body = null;
					delete headers['content-length'];
					delete headers['content-type'];
				}
				url = nextUrl;
				continue;
			}

			// The reverse proxy cannot show a player where its own session went:
			// a refusal here (an expired backend sign-in, a rotated proxy
			// session) would stall playback silently, so say which it was.
			if ((status === 401 || status === 403) && isRead) {
				console.warn(
					`Proxy session refused (${status})${signedByProxy ? ' by the Materialious session' : ''}: ${url.origin}${url.pathname}`
				);
			}

			if (returnResponseAsJson) {
				const responseBody = await readLimited(upstream.body, MAX_BUFFERED_RESPONSE_BYTES);
				const setCookie = upstream.headers['set-cookie'];
				const payload = JSON.stringify({
					status,
					cookies: setCookie ? [].concat(setCookie) : [],
					body: responseBody.toString('utf8')
				});
				if (clientRes.destroyed) return;
				clientRes.writeHead(200, {
					'Content-Type': 'application/json',
					'Cache-Control': 'no-store'
				});
				return clientRes.end(payload);
			}

			if (returnHeadersAsJson) {
				await upstream.body.dump();
				const payload = JSON.stringify(upstream.headers);
				sendCorsResponse(clientRes, 200, {
					'Content-Type': 'application/json',
					'Content-Length': Buffer.byteLength(payload)
				});
				return clientRes.end(payload);
			}

			sendCorsResponse(clientRes, status, withoutHopByHop(upstream.headers));
			return await pipeline(upstream.body, clientRes);
		}
	} catch (err) {
		if (abort.signal.aborted) return; // The client went away.
		const reason = describeError(err);
		console.error(`Proxy request error: ${reason} (${url.origin}${url.pathname})`);
		if (clientRes.headersSent) return clientRes.destroy(err);
		clientRes.writeHead(500, { 'Content-Type': 'text/plain' });
		clientRes.end(`Proxy error: ${reason}`);
	}
}

/** Creates the `/<url>` proxy handler. */
function createProxyHandler({ getDispatcher, proxySession }) {
	return async function handleProxyRequest(req, res) {
		if (!req.url || req.url === '/') {
			res.writeHead(400, { 'Content-Type': 'text/plain' });
			return res.end('No URL provided.');
		}

		let targetUrl;
		try {
			targetUrl = parseTargetUrl(req.url);
		} catch (err) {
			res.writeHead(400, { 'Content-Type': 'text/plain' });
			return res.end(`Invalid URL: ${err.message}`);
		}

		await proxyRequest(req, res, targetUrl, getDispatcher, proxySession);
	};
}

module.exports = { createProxyHandler, parseTargetUrl, describeError };
