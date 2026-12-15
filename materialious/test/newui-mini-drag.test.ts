import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	directionAllowed,
	dragVelocity,
	followDistance,
	settleDuration,
	shouldSwitch,
	startsVertical
} from '../src/lib/newui/miniDragLogic.ts';
import { pickStoryboard } from '../src/lib/player/storyboard.ts';
import { startupBegin, startupMark, startupMarkOnce, startupMarks } from '../src/lib/startupTiming.ts';

test('velocity is read over the last 100 ms and is positive downwards', () => {
	assert.equal(dragVelocity([]), 0);
	assert.equal(dragVelocity([{ y: 0, t: 0 }]), 0);
	// Slow, then a quick flick down in the last 50 ms.
	const samples = [
		{ y: 0, t: 0 },
		{ y: 10, t: 100 },
		{ y: 20, t: 200 },
		{ y: 60, t: 250 }
	];
	assert.equal(dragVelocity(samples), (60 - 20) / 50);
	assert.ok(dragVelocity(samples) > 0.3);
	assert.ok(dragVelocity([{ y: 100, t: 0 }, { y: 40, t: 80 }]) < 0);
});

test('the player follows the finger the free way and resists the other', () => {
	assert.equal(followDistance(80, 'full'), 80);
	assert.ok(Math.abs(followDistance(-80, 'full')) < 20);
	assert.equal(followDistance(-80, 'mini'), -80);
	assert.ok(Math.abs(followDistance(80, 'mini')) < 20);
});

test('a drag switches state past a share of the height or on a flick', () => {
	// 200 px tall player: 30 % is 60 px down to minimise, 40 % is 80 px up to expand.
	assert.equal(shouldSwitch(50, 0.1, 'full', 200), false);
	assert.equal(shouldSwitch(70, 0.1, 'full', 200), true);
	assert.equal(shouldSwitch(30, 0.8, 'full', 200), true);
	assert.equal(shouldSwitch(10, 0.9, 'full', 200), false);
	assert.equal(shouldSwitch(-70, -0.1, 'mini', 200), false);
	assert.equal(shouldSwitch(-90, -0.1, 'mini', 200), true);
	assert.equal(shouldSwitch(-30, -0.8, 'mini', 200), true);
	// The wrong way never switches.
	assert.equal(shouldSwitch(-120, -1, 'full', 200), false);
	assert.equal(shouldSwitch(120, 1, 'mini', 200), false);
});

test('settling is faster for a faster finger, within bounds', () => {
	assert.equal(settleDuration(100, 0), 260);
	assert.equal(settleDuration(100, 5), 110);
	assert.equal(settleDuration(300, 0.5), 320);
	assert.equal(settleDuration(100, 0.5), 200);
});

test('a drag begins only when mostly vertical and in the allowed direction', () => {
	assert.equal(startsVertical(2, 6), false);
	assert.equal(startsVertical(2, 12), true);
	assert.equal(startsVertical(20, 12), false);
	assert.equal(directionAllowed(10, 'full'), true);
	assert.equal(directionAllowed(-10, 'full'), false);
	assert.equal(directionAllowed(-10, 'mini'), true);
});

test('the storyboard picked is the smallest at least 160 px wide', () => {
	const boards = [48, 80, 160, 320].map((width) => ({ width }));
	assert.equal(pickStoryboard(boards)?.width, 160);
	assert.equal(pickStoryboard([{ width: 48 }, { width: 80 }])?.width, 80);
	assert.equal(pickStoryboard([])?.width, undefined);
	assert.equal(pickStoryboard([{ width: 320 }, { width: 80 }])?.width, 320);
});

test('startup marks keep stage order and ignore a video that has not begun', () => {
	startupMark('nobegin', 'x');
	assert.deepEqual(startupMarks('nobegin'), []);
	startupBegin('abc');
	startupMark('abc', 'one');
	startupMarkOnce('abc', 'two');
	startupMarkOnce('abc', 'two');
	assert.deepEqual(startupMarks('abc').map((mark) => mark.stage), ['one', 'two']);
});

test('a sideways drag of the miniplayer dismisses it past 40 % of its width or on a flick', async () => {
	const { dragVelocityX, shouldDismiss, startsHorizontal } = await import(
		'../src/lib/newui/miniDragLogic.ts'
	);
	assert.equal(startsHorizontal(12, 2), true);
	assert.equal(startsHorizontal(12, 12), false);
	assert.equal(startsHorizontal(4, 0), false);
	assert.equal(dragVelocityX([{ y: 0, x: 0, t: 0 }, { y: 0, x: -60, t: 50 }]), -1.2);
	// 360 px wide: 144 px is 40 %.
	assert.equal(shouldDismiss(-100, -0.1, 360), false);
	assert.equal(shouldDismiss(-150, -0.1, 360), true);
	assert.equal(shouldDismiss(150, 0.1, 360), true);
	assert.equal(shouldDismiss(-40, -0.8, 360), true);
	// A flick back the other way does not dismiss.
	assert.equal(shouldDismiss(-40, 0.8, 360), false);
});
