import assert from 'node:assert/strict';
import { test } from 'node:test';
import { behindLiveEdge } from '../src/lib/player/liveEdge.ts';

test('behind means more than 15 s from the edge', () => {
	assert.equal(behindLiveEdge(1000, 995), false);
	assert.equal(behindLiveEdge(1000, 985), false);
	assert.equal(behindLiveEdge(1000, 984), true);
	assert.equal(behindLiveEdge(0, 0), false);
	assert.equal(behindLiveEdge(Infinity, 10), false);
});
