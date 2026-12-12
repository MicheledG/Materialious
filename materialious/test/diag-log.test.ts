// Run with: node --test test/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	DIAG_LIMIT,
	diagAllowed,
	diagLine,
	resetDiagLimiter,
	sanitizeDiag
} from '../src/lib/server/diagLog.ts';

test('30 lines a minute per session, then refused; another session is unaffected', () => {
	resetDiagLimiter();
	for (let i = 0; i < DIAG_LIMIT; i++) assert.equal(diagAllowed('s:a', 1000 + i), true);
	assert.equal(diagAllowed('s:a', 2000), false);
	assert.equal(diagAllowed('s:b', 2000), true);
	assert.equal(diagAllowed('s:a', 1000 + 61_000), true);
});

test('secret-looking keys are dropped and strings are bounded', () => {
	const clean = sanitizeDiag({
		innerWidth: 834,
		cookie: 'x',
		authToken: 'y',
		ua: 'a'.repeat(5000)
	}) as Record<string, unknown>;
	assert.equal(clean.innerWidth, 834);
	assert.equal('cookie' in clean, false);
	assert.equal('authToken' in clean, false);
	assert.equal((clean.ua as string).length, 400);
});

test('the line has the [diag] prefix and the page URL without its query', () => {
	const line = diagLine({ url: 'https://x.test/watch?v=abc#t', innerWidth: 1194 });
	assert.ok(line.startsWith('[diag] {'));
	assert.ok(line.includes('"url":"https://x.test/watch"'));
});
