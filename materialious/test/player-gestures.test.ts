// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	DOUBLE_TAP_MS,
	HOLD_MS,
	SEEK_IDLE_MS,
	createGestureTracker,
	pinchFill,
	seekTarget,
	type GestureTimers
} from '../src/lib/player/gestures.ts';

function harness(canHold: () => boolean = () => true) {
	let now = 0;
	let nextId = 1;
	const pending = new Map<number, { at: number; fn: () => void }>();
	const timers: GestureTimers = {
		setTimeout(fn, ms) {
			const id = nextId++;
			pending.set(id, { at: now + ms, fn });
			return id;
		},
		clearTimeout(handle) {
			pending.delete(handle as number);
		}
	};
	const log: string[] = [];
	const tracker = createGestureTracker(
		{
			onSingleTap: (p) => log.push(`single:${p}`),
			onSeek: (side, count) => log.push(`seek:${side}:${count}`),
			onSeekEnd: () => log.push('seekEnd'),
			onHoldStart: () => log.push('holdStart'),
			onHoldEnd: () => log.push('holdEnd'),
			onDoubleClick: () => log.push('dblclick')
		},
		{ timers, canHold }
	);
	function advance(ms: number) {
		const target = now + ms;
		for (;;) {
			const due = [...pending.entries()]
				.filter(([, t]) => t.at <= target)
				.sort((a, b) => a[1].at - b[1].at)[0];
			if (!due) break;
			pending.delete(due[0]);
			now = due[1].at;
			due[1].fn();
		}
		now = target;
	}
	function tap(side: 'left' | 'right', kind: 'touch' | 'mouse' = 'touch', holdFor = 50) {
		tracker.down(1, kind, 100, 100, side);
		advance(holdFor);
		tracker.up(1, 100, 100);
	}
	return { tracker, log, advance, tap };
}

test('a lone touch tap becomes a single tap after the double-tap window', () => {
	const h = harness();
	h.tap('right');
	assert.deepEqual(h.log, []);
	h.advance(DOUBLE_TAP_MS);
	assert.deepEqual(h.log, ['single:touch']);
});

test('a second tap on the same side seeks and cancels the single tap', () => {
	const h = harness();
	h.tap('right');
	h.advance(100);
	h.tap('right');
	h.advance(DOUBLE_TAP_MS * 2);
	assert.deepEqual(h.log, ['seek:right:1']);
});

test('taps accumulate while seeking and each seeks at once', () => {
	const h = harness();
	h.tap('left');
	h.advance(100);
	h.tap('left');
	h.advance(300);
	h.tap('left');
	h.advance(300);
	h.tap('left');
	assert.deepEqual(h.log, ['seek:left:1', 'seek:left:2', 'seek:left:3']);
	h.advance(SEEK_IDLE_MS);
	assert.deepEqual(h.log.slice(3), ['seekEnd']);
});

test('accumulation restarts from one after it went idle', () => {
	const h = harness();
	h.tap('right');
	h.advance(50);
	h.tap('right');
	h.advance(SEEK_IDLE_MS + 10);
	h.tap('right');
	h.advance(50);
	h.tap('right');
	assert.deepEqual(h.log, ['seek:right:1', 'seekEnd', 'seek:right:1']);
});

test('a tap on the other side while seeking ends the run and starts a new tap', () => {
	const h = harness();
	h.tap('right');
	h.advance(50);
	h.tap('right');
	h.advance(100);
	h.tap('left');
	assert.deepEqual(h.log, ['seek:right:1', 'seekEnd']);
	h.advance(50);
	h.tap('left');
	assert.deepEqual(h.log, ['seek:right:1', 'seekEnd', 'seek:left:1']);
});

test('taps on opposite sides do not pair into a seek', () => {
	const h = harness();
	h.tap('left');
	h.advance(50);
	h.tap('right');
	h.advance(DOUBLE_TAP_MS * 2);
	assert.deepEqual(h.log, ['single:touch']);
});

test('a second tap after the window is a fresh single tap', () => {
	const h = harness();
	h.tap('right');
	h.advance(DOUBLE_TAP_MS + 50);
	h.tap('right');
	h.advance(DOUBLE_TAP_MS);
	assert.deepEqual(h.log, ['single:touch', 'single:touch']);
});

test('holding for the threshold starts the hold and release ends it without a tap', () => {
	const h = harness();
	h.tracker.down(1, 'touch', 100, 100, 'right');
	h.advance(HOLD_MS - 1);
	assert.deepEqual(h.log, []);
	h.advance(1);
	assert.deepEqual(h.log, ['holdStart']);
	h.tracker.up(1, 100, 100);
	h.advance(1000);
	assert.deepEqual(h.log, ['holdStart', 'holdEnd']);
});

test('a short press is not a hold', () => {
	const h = harness();
	h.tap('right', 'touch', HOLD_MS - 10);
	h.advance(DOUBLE_TAP_MS);
	assert.deepEqual(h.log, ['single:touch']);
});

test('moving past the slop cancels both tap and hold', () => {
	const h = harness();
	h.tracker.down(1, 'touch', 100, 100, 'right');
	h.tracker.move(1, 100, 140);
	h.advance(HOLD_MS + 100);
	h.tracker.up(1, 100, 140);
	h.advance(1000);
	assert.deepEqual(h.log, []);
});

test('small jitter still counts as a tap', () => {
	const h = harness();
	h.tracker.down(1, 'touch', 100, 100, 'right');
	h.tracker.move(1, 103, 102);
	h.tracker.up(1, 103, 102);
	h.advance(DOUBLE_TAP_MS);
	assert.deepEqual(h.log, ['single:touch']);
});

test('a hold during accumulation ends the seek run', () => {
	const h = harness();
	h.tap('right');
	h.advance(50);
	h.tap('right');
	h.tracker.down(1, 'touch', 100, 100, 'right');
	h.advance(HOLD_MS);
	assert.deepEqual(h.log, ['seek:right:1', 'seekEnd', 'holdStart']);
});

test('no hold when the video cannot be held (paused)', () => {
	const h = harness(() => false);
	h.tracker.down(1, 'touch', 100, 100, 'right');
	h.advance(HOLD_MS + 100);
	h.tracker.up(1, 100, 100);
	h.advance(DOUBLE_TAP_MS);
	assert.deepEqual(h.log, ['single:touch']);
});

test('a second finger cancels the gesture', () => {
	const h = harness();
	h.tracker.down(1, 'touch', 100, 100, 'right');
	h.tracker.down(2, 'touch', 200, 100, 'right');
	h.advance(HOLD_MS + 100);
	h.tracker.up(1, 100, 100);
	h.tracker.up(2, 200, 100);
	h.advance(1000);
	assert.deepEqual(h.log, []);
});

test('pointer cancel while holding restores', () => {
	const h = harness();
	h.tracker.down(1, 'touch', 100, 100, 'left');
	h.advance(HOLD_MS);
	h.tracker.cancel(1);
	assert.deepEqual(h.log, ['holdStart', 'holdEnd']);
});

test('mouse: one click is a single click, two quick clicks are a double click', () => {
	const h = harness();
	h.tap('left', 'mouse');
	h.advance(DOUBLE_TAP_MS);
	assert.deepEqual(h.log, ['single:mouse']);
	h.tap('right', 'mouse');
	h.advance(80);
	h.tap('left', 'mouse');
	h.advance(1000);
	assert.deepEqual(h.log, ['single:mouse', 'dblclick']);
});

test('mouse hold also holds, without a click on release', () => {
	const h = harness();
	h.tracker.down(1, 'mouse', 100, 100, 'right');
	h.advance(HOLD_MS);
	h.tracker.up(1, 100, 100);
	h.advance(1000);
	assert.deepEqual(h.log, ['holdStart', 'holdEnd']);
});

test('destroy ends a running hold and drops timers', () => {
	const h = harness();
	h.tracker.down(1, 'touch', 100, 100, 'right');
	h.advance(HOLD_MS);
	h.tracker.destroy();
	h.advance(5000);
	assert.deepEqual(h.log, ['holdStart', 'holdEnd']);
});

test('seekTarget clamps to zero and to the known end', () => {
	assert.equal(seekTarget(5, 'left', 10, 100), 0);
	assert.equal(seekTarget(50, 'left', 10, 100), 40);
	assert.equal(seekTarget(50, 'right', 10, 100), 60);
	assert.equal(seekTarget(95, 'right', 10, 100), 100);
	assert.equal(seekTarget(95, 'right', 10, 0), 105);
});

test('a pinch out fills the screen and a pinch in fits it again', () => {
	assert.equal(pinchFill(100, 140, false), true);
	assert.equal(pinchFill(100, 60, true), false);
});

test('a small pinch keeps the current mode', () => {
	assert.equal(pinchFill(100, 110, false), false);
	assert.equal(pinchFill(100, 95, true), true);
	assert.equal(pinchFill(0, 50, true), true);
});
