// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	MAX_TIMER_GAP_BEFORE_MISSED_STALL_MS,
	hasMissedStall,
	remainingStallMs,
	stallElapsedMs
} from '../src/lib/player/stallWatchdog.ts';

const STALL_TIMEOUT = 12_000;

test('a playing video that has not moved stalls at the timeout', () => {
	assert.equal(stallElapsedMs(0, STALL_TIMEOUT), STALL_TIMEOUT);
	assert.equal(remainingStallMs(STALL_TIMEOUT, stallElapsedMs(0, STALL_TIMEOUT)), 0);
	assert.equal(remainingStallMs(STALL_TIMEOUT, stallElapsedMs(1_000, STALL_TIMEOUT)), 1_000);
	assert.equal(remainingStallMs(STALL_TIMEOUT, stallElapsedMs(0, 2_000)), 10_000);
	assert.equal(remainingStallMs(STALL_TIMEOUT, stallElapsedMs(0, STALL_TIMEOUT + 5_000)), 0);
});

test('an idle SABR session gives up much sooner than a timed one', () => {
	assert.equal(remainingStallMs(2_000, stallElapsedMs(0, 1_000)), 1_000);
	assert.equal(remainingStallMs(2_000, stallElapsedMs(1_000, 3_000)), 0);
	assert.equal(remainingStallMs(12_000, stallElapsedMs(1_000, 3_000)), 10_000);
});

test('a frozen page resumes into a stall it never saw, and gets the whole timeout', () => {
	// The page froze right after its last check: the timer counted half a
	// second while forty passed on the wall clock.
	assert.ok(hasMissedStall(40_000, 500));
	// The stall is re-dated to the resume, so the video waits the full
	// timeout from there instead of the instant the ancient start would give.
	assert.equal(remainingStallMs(STALL_TIMEOUT, stallElapsedMs(40_500, 40_500)), STALL_TIMEOUT);
});

test('a resume never waits beyond the timeout, however little the timer counted', () => {
	assert.equal(remainingStallMs(STALL_TIMEOUT, stallElapsedMs(0, -1)), STALL_TIMEOUT);
});

test('ordinary timer jitter is not a freeze', () => {
	assert.ok(!hasMissedStall(5_000, 5_000));
	assert.ok(!hasMissedStall(5_400, 5_000));
	assert.ok(!hasMissedStall(5_000 + MAX_TIMER_GAP_BEFORE_MISSED_STALL_MS, 5_000));
	assert.ok(hasMissedStall(5_000 + MAX_TIMER_GAP_BEFORE_MISSED_STALL_MS + 1, 5_000));
});

test('frozen time is measured even while a stall was already running', () => {
	// A page frozen mid-stall: eleven seconds of it passed while the timers
	// stopped, so the stall must be re-timed from the resume.
	assert.ok(hasMissedStall(20_000, 9_000));
});
