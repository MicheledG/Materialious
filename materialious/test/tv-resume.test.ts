// When a screen refreshes after the app comes back, and where the viewer ends up (src/lib/tv/resume.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	DEEP_INDEX,
	RESET_SHARE,
	STALE_AFTER_MS,
	changedShare,
	isStale,
	refreshPlacement
} from '../src/lib/tv/resume';

test('a feed is stale from ten minutes on, and never loaded is stale', () => {
	const now = 1_000_000_000;
	assert.equal(isStale(now - STALE_AFTER_MS + 1, now), false);
	assert.equal(isStale(now - STALE_AFTER_MS, now), true);
	assert.equal(isStale(0, now), true);
	assert.equal(isStale(now - 5000, now, 1000), true);
});

test('the changed share is the part of the new list the old one lacked', () => {
	assert.equal(changedShare(['a', 'b', 'c'], ['a', 'b', 'c']), 0);
	assert.equal(changedShare(['a', 'b', 'c', 'd'], ['x', 'y', 'c', 'd']), 0.5);
	assert.equal(changedShare(['a'], ['x', 'y']), 1);
	assert.equal(changedShare(['a'], []), 0);
	assert.equal(changedShare([], ['a']), 1);
});

test('a viewer at the top, or nowhere, gets the top', () => {
	assert.equal(refreshPlacement(undefined, 0), 'top');
	assert.equal(refreshPlacement({ row: 0, index: 0 }, 0), 'top');
	assert.equal(refreshPlacement({ row: 0, index: DEEP_INDEX - 1 }, 0.1), 'top');
});

test('a viewer deep in a row keeps their card while the front is mostly the same', () => {
	assert.equal(refreshPlacement({ row: 0, index: DEEP_INDEX }, 0.2), 'keep');
	assert.equal(refreshPlacement({ row: 3, index: 1 }, RESET_SHARE - 0.01), 'keep');
});

test('a viewer deep in a row starts over when the front is mostly new', () => {
	assert.equal(refreshPlacement({ row: 3, index: 1 }, RESET_SHARE), 'top');
	assert.equal(refreshPlacement({ row: 0, index: 9 }, 1), 'top');
});
