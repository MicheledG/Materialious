// Where a row or a list scrolls to keep the focused element on screen (src/lib/tv/scroll.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextOffset } from '../src/lib/tv/scroll.js';

test('an item already inside the frame does not move it', () => {
	assert.equal(nextOffset(0, 100, 400, 1000, 24, 24, 5000), 0);
	assert.equal(nextOffset(300, 400, 700, 1000, 24, 24, 5000), 300);
});

test('an item past the far edge scrolls by the least that shows it', () => {
	assert.equal(nextOffset(0, 1360, 1700, 1488, 24, 24, 5000), 1700 - 1488 + 24);
});

test('an item before the near edge scrolls back to it', () => {
	assert.equal(nextOffset(800, 500, 840, 1488, 24, 24, 5000), 476);
});

test('the offset stays between the start and the end of the content', () => {
	assert.equal(nextOffset(0, -50, 100, 1000, 24, 24, 5000), 0);
	assert.equal(nextOffset(0, 4900, 5300, 1000, 24, 24, 4300), 4300);
	assert.equal(nextOffset(0, 400, 700, 1000, 24, 24, -10), 0);
});
