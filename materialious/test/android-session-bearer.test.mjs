// Tests which headers the Android proxy (nodejsAndroid/index.js) hands to the
// upstream, and in particular the session's Authorization: forwarded when the
// page sets one, added for the backend's own origin only, never across an
// origin or a redirect, and never logged.
//
// The proxy listens on a fixed port at import time, so it runs in a child
// process: the child loads it, drives it through the Capacitor bridge and
// reports the headers the upstream received, plus the child's own output.
// Each scenario runs against the sources and against the bundle the app ships
// (static/nodejsAndroid/index.js, built by `npm run build:android-node`), so
// the pin holds for the minified code too; without the bundle the second run
// is skipped.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROXY_PORT = 3000;
const PROXY_TOKEN = 'x'.repeat(43);

/**
 * @typedef {{ status: number | undefined, headers: Record<string, string | string[] | undefined> }} ProxiedRequest
 * @typedef {{ requests: ProxiedRequest[], proxyOutput: string }} ChildResult
 */

/** Everything a scenario's child needs: a fake bridge, the proxy, and helpers. */
const PRELUDE = `
const [entry, port, scenario, scenarioToken] = process.argv.slice(1);
const proxyToken = 'x'.repeat(43);
const http = require('http');
const { EventEmitter } = require('events');

// A minimal Capacitor bridge: what index.js expects from the native side.
const channel = new EventEmitter();
channel.post = () => {};
const proxyBridge = { app: { datadir: () => require('os').tmpdir() }, channel };
const Module = require('module');
const load = Module._load;
Module._load = function (request, ...rest) {
	if (request === 'bridge') return proxyBridge;
	return load.call(this, request, ...rest);
};
require(entry);

function waitForProxy() {
	return new Promise((resolve) => {
		const attempt = () => {
			http
				.get({ host: '127.0.0.1', port, path: '/check-nodejs' }, (res) => {
					res.resume();
					res.on('end', resolve);
				})
				.on('error', () => setTimeout(attempt, 50));
		};
		attempt();
	});
}

function proxyGet(target, headers = {}) {
	return new Promise((resolve, reject) => {
		http
			.request(
				{ host: '127.0.0.1', port, path: '/' + target, method: 'GET', headers },
				(res) => {
					res.resume();
					res.on('end', () => resolve(res.statusCode));
				}
			)
			.on('error', reject)
			.end();
	});
}

function upstream(onRequest) {
	const server = http.createServer((req, res) => {
		onRequest(req.headers);
		res.writeHead(200, { 'Content-Type': 'text/plain' });
		res.end('ok');
	});
	return new Promise((resolve) =>
		server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
	);
}
`;

/** A session the runtime has: the page's handshake landed, and so did the sign-in. */
const BEARER_SCENARIO = `
(async () => {
	let lastHeaders;
	const backend = await upstream((headers) => (lastHeaders = headers));
	const backendOrigin = 'http://127.0.0.1:' + backend.port;
	const other = await upstream((headers) => (lastHeaders = headers));

	const requests = [];
	const record = async (status) => requests.push({ status, headers: lastHeaders });
	const proxyHeaders = { 'x-materialious-session': proxyToken };

	await waitForProxy();
	channel.emit('set-proxy-session', proxyToken, 'req-1', false);
	channel.emit('set-materialious-session', backendOrigin, 'secret-token');

	// 1. A page request with no credentials gets the session's bearer.
	lastHeaders = undefined;
	await record(await proxyGet(backendOrigin + '/api/v1/videos/abc?local=true', proxyHeaders));

	// 2. An Authorization the page set itself is forwarded, not replaced.
	lastHeaders = undefined;
	await record(
		await proxyGet(backendOrigin + '/api/user/me', {
			...proxyHeaders,
			authorization: 'Bearer page-token'
		})
	);

	// 3. Another origin never sees the session.
	lastHeaders = undefined;
	await record(await proxyGet('http://127.0.0.1:' + other.port + '/api/v1/popular', proxyHeaders));

	// 4. A lookalike address never sees the session.
	lastHeaders = undefined;
	await record(await proxyGet(backendOrigin + '.evil.test/api/v1/popular', proxyHeaders));

	console.log('RESULT ' + JSON.stringify({ requests }));
	backend.server.close();
	other.server.close();
	process.exit(0);
})().catch((error) => {
	console.error(error);
	process.exit(1);
});
`;

/**
 * A runtime that lost its session: the Node process was started again under a
 * live page, which sent its handshake long ago. The page answers
 * proxy-session-required with that same handshake, its token persisted.
 */
const RESTORE_SCENARIO = `
(async () => {
	const backend = await upstream(() => {});
	const backendOrigin = 'http://127.0.0.1:' + backend.port;
	const proxyHeaders = { 'x-materialious-session': proxyToken };

	await waitForProxy();
	// A second load of the runtime the page is still showing: a new process.
	const posts = [];
	const originalPost = channel.post;
	channel.post = (eventName, data) => {
		posts.push({ eventName, data });
		if (eventName === 'proxy-session-required') {
			// The page answers with the token it already holds.
			setTimeout(() => channel.emit('refresh-proxy-session', proxyToken), 100);
		}
	};
	channel.emit('set-materialious-session', backendOrigin, 'secret-token');

	const early = await proxyGet(backendOrigin + '/api/v1/videos/early', proxyHeaders);

	console.log('RESULT ' + JSON.stringify({ early, posts: posts.map((post) => post.eventName) }));
	backend.server.close();
	process.exit(0);
})().catch((error) => {
	console.error(error);
	process.exit(1);
});
`;

/**
 * A redirect to another origin: the request goes back to the page's proxy, a
 * new hop with no credentials of its own, so the session must not follow it.
 */
const REDIRECT_SCENARIO = `
(async () => {
	const backend = await upstream(() => {});
	const backendOrigin = 'http://127.0.0.1:' + backend.port;
	const other = await upstream((headers) => (lastHeaders = headers));
	const otherOrigin = 'http://127.0.0.1:' + other.port;

	// The backend answers 302 to the other origin.
	backend.server.close();
	const redirecting = http.createServer((req, res) => {
		res.writeHead(302, { Location: otherOrigin + '/api/v1/popular' });
		res.end();
	});
	await new Promise((resolve) => redirecting.listen(backend.port, '127.0.0.1', resolve));

	const proxyHeaders = { 'x-materialious-session': proxyToken };
	await waitForProxy();
	channel.emit('set-proxy-session', proxyToken, 'req-1', false);
	channel.emit('set-materialious-session', backendOrigin, 'secret-token');

	let lastHeaders;
	const status = await proxyGet(backendOrigin + '/api/v1/redirected', proxyHeaders);

	console.log('RESULT ' + JSON.stringify({ requests: [{ status, headers: lastHeaders }] }));
	redirecting.close();
	other.server.close();
	process.exit(0);
})().catch((error) => {
	console.error(error);
	process.exit(1);
});
`;

function driverSource(scenario) {
	return PRELUDE + scenario;
}
/** @returns {Promise<Record<string, unknown> & { proxyOutput: string }>} */
function runChild(entry, scenario) {
	const args = ['-e', driverSource(scenario), '--', entry, String(PROXY_PORT), PROXY_TOKEN];
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
		let out = '';
		let err = '';
		child.stdout.on('data', (chunk) => (out += chunk));
		child.stderr.on('data', (chunk) => (err += chunk));
		child.on('error', reject);
		child.on('exit', () => {
			const line = out.split('\n').find((value) => value.startsWith('RESULT '));
			if (!line) {
				reject(new Error(`child produced no result:\n${out}\n${err}`));
				return;
			}
			const result = JSON.parse(line.slice('RESULT '.length));
			// Everything the proxy itself wrote, minus the driver's own line.
			const proxyOutput = out
				.split('\n')
				.filter((value) => !value.startsWith('RESULT '))
				.join('\n');
			resolve({ ...result, proxyOutput: proxyOutput + err });
		});
	});
}

const sourceEntry = fileURLToPath(new URL('../nodejsAndroid/index.js', import.meta.url));
const bundleEntry = fileURLToPath(
	new URL('../static/nodejsAndroid/index.js', import.meta.url)
);
const bundleSkip = existsSync(bundleEntry)
	? false
	: 'run `npm run build:android-node` first';

/** The sources, then the bundle the app ships. */
const entries = [
	{ label: 'sources', entry: sourceEntry, skip: false },
	{ label: 'bundle', entry: bundleEntry, skip: bundleSkip }
];

for (const { label, entry, skip } of entries) {
	test(`the Android proxy sends the session bearer to the backend origin only (${label})`, { skip }, async () => {
		const { requests, proxyOutput } = await runChild(entry, BEARER_SCENARIO);

		const [first, second, otherOrigin, lookalike] = requests;
		assert.equal(first.status, 200);
		assert.equal(first.headers?.authorization, 'Bearer secret-token');
		// The proxy's own session header never reaches the upstream.
		assert.equal(first.headers?.['x-materialious-session'], undefined);

		// A caller's own Authorization wins over the session's.
		assert.equal(second.headers?.authorization, 'Bearer page-token');

		// Nothing leaves the backend's origin.
		assert.notEqual(otherOrigin.headers?.authorization, 'Bearer secret-token');
		assert.notEqual(lookalike.headers?.authorization, 'Bearer secret-token');

		// The token is never logged.
		assert.equal(proxyOutput.includes('secret-token'), false);
	});

	test(`the session bearer does not follow a redirect to another origin (${label})`, { skip }, async () => {
		const { requests } = await runChild(entry, REDIRECT_SCENARIO);
		const [redirected] = requests;
		assert.notEqual(redirected.headers?.authorization, 'Bearer secret-token');
	});

	test(`a runtime that lost its session asks the page, and serves what it restores (${label})`, { skip }, async () => {
		const { early, posts } = await runChild(entry, RESTORE_SCENARIO);

		// Held for the page's answer, not refused for the rest of the page's life.
		assert.equal(early, 200);
		assert.ok(posts.includes('proxy-session-required'));
	});
}
