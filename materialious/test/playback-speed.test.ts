// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { effectivePlaybackSpeed, parsePlaybackSpeed } from '../src/lib/player/playbackSpeed.ts';

test('numbers and numeric text give the same speed', () => {
	assert.equal(parsePlaybackSpeed(1.5), 1.5);
	assert.equal(parsePlaybackSpeed('1.5'), 1.5);
	assert.equal(parsePlaybackSpeed(' 1.5 '), 1.5);
	assert.equal(parsePlaybackSpeed('1'), 1);
});

test('unusable values are rejected, not read as 0', () => {
	for (const bad of ['', '  ', 'fast', null, undefined, 0, -1, Number.NaN, {}]) {
		assert.equal(parsePlaybackSpeed(bad), undefined);
	}
	assert.equal(effectivePlaybackSpeed(''), 1);
	assert.equal(effectivePlaybackSpeed('abc'), 1);
});

test('speeds are kept in the range the player offers', () => {
	assert.equal(parsePlaybackSpeed(9), 4);
	assert.equal(parsePlaybackSpeed(0.01), 0.25);
});
