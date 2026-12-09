// Run with: node --test test/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	mintOrder,
	mintWithFallback,
	parseMinterPreference
} from '../src/lib/web/youtube/mintSelection.ts';

test('the backend mints first and the page runs BotGuard only when it cannot', () => {
	assert.deepEqual(mintOrder({ preference: 'auto', browserSupported: true }), [
		'server',
		'browser'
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

test('a failed backend mint falls back to the page', async () => {
	const failures: string[] = [];
	const result = await mintWithFallback(
		['server', 'browser'],
		{
			server: async () => {
				throw new Error('backend down');
			},
			browser: async () => 'browser-token'
		},
		(kind) => failures.push(kind)
	);
	assert.deepEqual(result, { token: 'browser-token', kind: 'browser' });
	assert.deepEqual(failures, ['server']);
});

test('the page is not asked when the backend mint works', async () => {
	let browserCalls = 0;
	const result = await mintWithFallback(['server', 'browser'], {
		server: async () => 'server-token',
		browser: async () => {
			browserCalls++;
			return 'browser-token';
		}
	});
	assert.equal(result.kind, 'server');
	assert.equal(browserCalls, 0);
});

test('an empty token counts as a failure and the last error is thrown', async () => {
	await assert.rejects(
		mintWithFallback(['server', 'browser'], {
			server: async () => '',
			browser: async () => {
				throw new Error('vm failed');
			}
		}),
		/vm failed/
	);
});
