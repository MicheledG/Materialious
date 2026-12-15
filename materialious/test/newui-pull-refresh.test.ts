import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	PULL_MAX,
	PULL_THRESHOLD,
	pullDistance,
	pullMove,
	pullProgress,
	pullReleases,
	pullStart
} from '../src/lib/newui/pullRefresh.ts';

test('the content follows the finger with growing resistance and never past the maximum', () => {
	assert.equal(pullDistance(-10), 0);
	assert.equal(pullDistance(0), 0);
	assert.ok(pullDistance(50) < 50 && pullDistance(50) > 0);
	assert.ok(pullDistance(100) - pullDistance(50) < pullDistance(50));
	assert.ok(pullDistance(10_000) <= PULL_MAX);
});

test('a pull from the top past the threshold refreshes on release', () => {
	let state = pullStart(100, 200, 0);
	state = pullMove(state, 102, 200 + PULL_THRESHOLD + 5, 0);
	assert.equal(pullReleases(state), true);
	assert.equal(pullProgress(state.distance), 1);
});

test('a short pull springs back', () => {
	let state = pullStart(100, 200, 0);
	state = pullMove(state, 100, 230, 0);
	assert.equal(pullReleases(state), false);
	assert.ok(pullProgress(state.distance) > 0 && pullProgress(state.distance) < 1);
});

test('a touch that starts below the top, scrolls the list or moves up is never a pull', () => {
	assert.equal(pullReleases(pullMove(pullStart(0, 200, 40), 0, 400, 0)), false);
	let state = pullStart(0, 200, 0);
	state = pullMove(state, 0, 260, 12);
	assert.equal(state.cancelled, true);
	state = pullMove(state, 0, 400, 0);
	assert.equal(pullReleases(state), false);
	assert.equal(pullReleases(pullMove(pullStart(0, 200, 0), 0, 150, 0)), false);
});

test('a sideways swipe is left to the page', () => {
	const state = pullMove(pullStart(10, 200, 0), 90, 206, 0);
	assert.equal(state.cancelled, true);
});
