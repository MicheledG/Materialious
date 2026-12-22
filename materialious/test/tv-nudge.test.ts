import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nudgeDue } from '../src/lib/player/tvStreaming.ts';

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
