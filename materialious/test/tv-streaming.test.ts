// The TV's gap padding (src/lib/player/tvStreaming.ts): Shaka's own Tizen profile pads a gap jump by
// two seconds, and the first buffered range starts a hair after 0, so every start lost two seconds.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TV_GAP_PADDING } from '../src/lib/player/tvStreaming';

// Shaka's GapJumpingController: where a jump over the gap before `start` lands.
const jumpTarget = (start: number, padding: number) =>
	padding ? Math.ceil((start + padding) * 100) / 100 : start;

test('the padding is far under what a viewer could miss', () => {
	assert.ok(TV_GAP_PADDING > 0, 'a padding clears the rounding of the video element');
	assert.ok(TV_GAP_PADDING <= 0.25, 'but costs no more than a few frames');
});

test('a jump over the gap at the start lands within a fraction of a second of it', () => {
	assert.equal(jumpTarget(0.01, 2), 2.01, 'what Shaka does on a Tizen set unless told otherwise');
	assert.ok(jumpTarget(0.01, TV_GAP_PADDING) - 0.01 <= 0.25);
	assert.ok(jumpTarget(120.04, TV_GAP_PADDING) - 120.04 <= 0.25);
});
