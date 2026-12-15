// The TV's Auto quality floor (src/lib/player/autoFloor.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { autoMinHeight } from '../src/lib/player/autoFloor.ts';

const ladder = [144, 360, 720, 1080, 1440, 2160].map((height) => ({
	height,
	width: Math.round((height * 16) / 9)
}));

test('a 1080p screen floors Auto at 1080', () => {
	assert.equal(autoMinHeight(ladder, 1920, 1080, 1), 1080);
	assert.equal(autoMinHeight(ladder, 960, 540, 2), 1080);
});

test('never above what fits the screen or what the video has', () => {
	assert.equal(autoMinHeight(ladder, 1280, 720, 1), 720);
	assert.equal(autoMinHeight(ladder.slice(0, 3), 1920, 1080, 1), 720);
	assert.equal(autoMinHeight([], 1920, 1080, 1), 0);
});
