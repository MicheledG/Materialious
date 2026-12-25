import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canPlayOn, nudgeDue } from '../src/lib/player/tvStreaming.ts';

const stuck = { stillMs: 3000, aheadSeconds: 20, readyState: 4, nudges: 0 };

test('a decoder that stands still with video ready is nudged', () => {
	assert.equal(nudgeDue(stuck), true);
});

test('a short pause, an empty buffer or a video that is not ready is not', () => {
	assert.equal(nudgeDue({ ...stuck, stillMs: 1500 }), false);
	assert.equal(nudgeDue({ ...stuck, aheadSeconds: 0.5 }), false);
	assert.equal(nudgeDue({ ...stuck, readyState: 2 }), false);
});

test('the second nudge waits longer, and there is no third', () => {
	assert.equal(nudgeDue({ ...stuck, nudges: 1 }), false);
	assert.equal(nudgeDue({ ...stuck, nudges: 1, stillMs: 5200 }), true);
	assert.equal(nudgeDue({ ...stuck, nudges: 2, stillMs: 60000 }), false);
});

test('a video held for its start, or with little ready, cannot play on yet', () => {
	const ready = { aheadSeconds: 2, readyState: 4, held: false };
	assert.equal(canPlayOn(ready), true);
	assert.equal(canPlayOn({ ...ready, held: true }), false);
	assert.equal(canPlayOn({ ...ready, aheadSeconds: 0.65 }), false);
	assert.equal(canPlayOn({ ...ready, readyState: 2 }), false);
});
