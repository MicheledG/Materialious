// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { shouldCountdown, startCountdown } from '../src/lib/player/autoplayCountdown.ts';

test('a countdown runs only when something would play next', () => {
	const base = { live: false, autoplayNext: false, inPlaylist: false, queued: 0 };
	assert.equal(shouldCountdown(base), false);
	assert.equal(shouldCountdown({ ...base, autoplayNext: true }), true);
	assert.equal(shouldCountdown({ ...base, inPlaylist: true }), true);
	assert.equal(shouldCountdown({ ...base, queued: 2 }), true);
	assert.equal(shouldCountdown({ ...base, autoplayNext: true, live: true }), false);
	// What was lined up follows a live that ended.
	assert.equal(shouldCountdown({ ...base, live: true, queued: 1 }), true);
	assert.equal(shouldCountdown({ ...base, live: true, inPlaylist: true }), true);
});

test('it ticks down and then finishes once', () => {
	let tick: () => void = () => {};
	let cleared = 0;
	const seen: number[] = [];
	let done = 0;
	startCountdown(
		3,
		(n) => seen.push(n),
		() => done++,
		{
			setInterval: (fn) => ((tick = fn), 1),
			clearInterval: () => cleared++
		}
	);
	tick();
	tick();
	assert.deepEqual(seen, [3, 2, 1]);
	assert.equal(done, 0);
	tick();
	assert.equal(done, 1);
	assert.equal(cleared, 1);
});

test('cancelling stops the timer', () => {
	let cleared = 0;
	const cancel = startCountdown(
		5,
		() => {},
		() => {},
		{ setInterval: () => 1, clearInterval: () => cleared++ }
	);
	cancel();
	assert.equal(cleared, 1);
});
