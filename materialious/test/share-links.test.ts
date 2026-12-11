// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { youtubeFirst } from '../src/lib/shareLinks.ts';

test('the YouTube link moves to the front, the rest keep their order', () => {
	const out = youtubeFirst([
		{ type: 'materialious' as const },
		{ type: 'invidious' as const },
		{ type: 'invidious redirect' as const },
		{ type: 'youtube' as const }
	]);
	assert.deepEqual(
		out.map((l) => l.type),
		['youtube', 'materialious', 'invidious', 'invidious redirect']
	);
});

test('without a YouTube link the order is unchanged', () => {
	const out = youtubeFirst([{ type: 'invidious' as const }, { type: 'materialious' as const }]);
	assert.deepEqual(
		out.map((l) => l.type),
		['invidious', 'materialious']
	);
});
