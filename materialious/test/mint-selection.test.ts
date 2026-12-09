// Run with: node --test test/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	mintOrder,
	mintWithFallback,
	parseMinterPreference
} from '../src/lib/web/youtube/mintSelection.ts';

test('a page that can run BotGuard tries it first and the backend second', () => {
	assert.deepEqual(mintOrder({ preference: 'auto', browserSupported: true }), [
		'browser',
		'server'
	]);
});

test('a page that cannot run BotGuard goes straight to the backend', () => {
	assert.deepEqual(mintOrder({ preference: 'auto', browserSupported: false }), ['server']);
	assert.deepEqual(mintOrder({ preference: 'browser', browserSupported: false }), ['server']);
});

test('a pinned minter has no fallback', () => {
	assert.deepEqual(mintOrder({ preference: 'server', browserSupported: true }), ['server']);
	assert.deepEqual(mintOrder({ preference: 'browser', browserSupported: true }), ['browser']);
});

test('the stored preference is read strictly', () => {
	assert.equal(parseMinterPreference('browser'), 'browser');
	assert.equal(parseMinterPreference('server'), 'server');
	assert.equal(parseMinterPreference('anything'), 'auto');
	assert.equal(parseMinterPreference(null), 'auto');
});

test('a failed browser mint falls back to the backend', async () => {
	const failures: string[] = [];
	const result = await mintWithFallback(
		['browser', 'server'],
		{
			browser: async () => {
				throw new Error('vm failed');
			},
			server: async () => 'server-token'
		},
		(kind) => failures.push(kind)
	);
	assert.deepEqual(result, { token: 'server-token', kind: 'server' });
	assert.deepEqual(failures, ['browser']);
});

test('the backend is not asked when the browser mint works', async () => {
	let serverCalls = 0;
	const result = await mintWithFallback(['browser', 'server'], {
		browser: async () => 'browser-token',
		server: async () => {
			serverCalls++;
			return 'server-token';
		}
	});
	assert.equal(result.kind, 'browser');
	assert.equal(serverCalls, 0);
});

test('an empty token counts as a failure and the last error is thrown', async () => {
	await assert.rejects(
		mintWithFallback(['browser', 'server'], {
			browser: async () => '',
			server: async () => {
				throw new Error('backend down');
			}
		}),
		/backend down/
	);
});
