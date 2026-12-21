import assert from 'node:assert/strict';
import test from 'node:test';

import {
	LATE_SEEK_MAX_PLAYED_SECONDS,
	POSITION_WAIT_MS,
	TV_POSITION_WAIT_MS,
	canApplyLatePosition,
	positionWaitMs,
	waitAtMost
} from '../src/lib/player/latePosition.ts';

const base = { position: 120, currentTime: 1, userSeeked: false, aborted: false };
const TIMED_OUT = Symbol('timed-out');

test('waitAtMost returns the value when it is quick', async () => {
	assert.equal(await waitAtMost(Promise.resolve(7), 50, TIMED_OUT), 7);
});

test('waitAtMost returns the marker for a slow value without cancelling it', async () => {
	const slow = new Promise<number>((resolve) => setTimeout(() => resolve(9), 80));
	assert.equal(await waitAtMost(slow, 10, TIMED_OUT), TIMED_OUT);
	assert.equal(await slow, 9);
});

test('waitAtMost treats a rejection as a timeout', async () => {
	assert.equal(await waitAtMost(Promise.reject(new Error('x')), 50, TIMED_OUT), TIMED_OUT);
});

test('a late position applies when nothing has happened yet', () => {
	assert.equal(canApplyLatePosition(base), true);
});

test('a late position is refused after the user sought', () => {
	assert.equal(canApplyLatePosition({ ...base, userSeeked: true }), false);
});

test('a late position is refused once more than a few seconds played', () => {
	assert.equal(
		canApplyLatePosition({ ...base, currentTime: LATE_SEEK_MAX_PLAYED_SECONDS + 1 }),
		false
	);
});

test('a late position is refused for an aborted load or an empty position', () => {
	assert.equal(canApplyLatePosition({ ...base, aborted: true }), false);
	assert.equal(canApplyLatePosition({ ...base, position: 0 }), false);
});

test('the TV waits longer for the saved position than a browser does', () => {
	assert.equal(positionWaitMs(false), POSITION_WAIT_MS);
	assert.equal(positionWaitMs(true), TV_POSITION_WAIT_MS);
	assert.ok(TV_POSITION_WAIT_MS > POSITION_WAIT_MS);
});
