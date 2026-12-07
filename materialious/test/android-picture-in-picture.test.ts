// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
//
// The geometry of the Android picture-in-picture window: it shows the video's
// place in the WebView, edge to edge, and is sized by the video's ratio.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	MAX_WINDOW_RATIO,
	MIN_WINDOW_RATIO,
	pipLayout
} from '../src/lib/android/pictureInPicture.ts';

const PHONE = { width: 412, height: 892 };

test('the window shows exactly the video, clipped to the WebView', () => {
	const layout = pipLayout(
		{ left: 0, top: 120, width: 412, height: 232 },
		PHONE.width,
		PHONE.height
	);
	assert.deepEqual(layout.sourceRect, { left: 0, top: 120, width: 412, height: 232 });
	assert.ok(Math.abs(layout.aspectRatio - 412 / 232) < 0.001);
});

test('a video partly above the WebView gives the part that is on screen', () => {
	const layout = pipLayout(
		{ left: 0, top: -40, width: 412, height: 232 },
		PHONE.width,
		PHONE.height
	);
	assert.deepEqual(layout.sourceRect, { left: 0, top: 0, width: 412, height: 192 });
});

test('a video larger than the WebView is cut at its edges, never past them', () => {
	const layout = pipLayout(
		{ left: -10, top: 800, width: 500, height: 300 },
		PHONE.width,
		PHONE.height
	);
	assert.deepEqual(layout.sourceRect, { left: 0, top: 800, width: 412, height: 92 });
});

test('fractional places become whole pixels, covering the video', () => {
	const layout = pipLayout(
		{ left: 0.4, top: 10.6, width: 411.2, height: 231.4 },
		PHONE.width,
		PHONE.height
	);
	assert.deepEqual(layout.sourceRect, { left: 0, top: 10, width: 412, height: 232 });
});

test("the aspect ratio follows the video, within Android's own window bounds", () => {
	const portrait = pipLayout(
		{ left: 0, top: 0, width: 300, height: 800 },
		PHONE.width,
		PHONE.height
	);
	assert.equal(portrait.aspectRatio, MIN_WINDOW_RATIO);
	// 400 x 600 is tall, but well inside what Android draws a window at.
	const tall = pipLayout({ left: 0, top: 0, width: 400, height: 600 }, PHONE.width, PHONE.height);
	assert.ok(Math.abs(tall.aspectRatio - 400 / 600) < 0.001);

	const ultrawide = pipLayout(
		{ left: 0, top: 0, width: 400, height: 100 },
		PHONE.width,
		PHONE.height
	);
	assert.equal(ultrawide.aspectRatio, MAX_WINDOW_RATIO);
});

test('without a video place the window shows the whole WebView', () => {
	for (const rect of [null, undefined, { left: 0, top: 0, width: 0, height: 0 }]) {
		const layout = pipLayout(rect, PHONE.width, PHONE.height);
		assert.equal(layout.sourceRect, null);
		assert.ok(Math.abs(layout.aspectRatio - PHONE.width / PHONE.height) < 0.001);
	}
});

test('a video fully off the WebView has no place to show', () => {
	const layout = pipLayout(
		{ left: 0, top: 900, width: 412, height: 232 },
		PHONE.width,
		PHONE.height
	);
	assert.equal(layout.sourceRect, null);
	assert.ok(Math.abs(layout.aspectRatio - 412 / 232) < 0.001);
});

test('an unreadable viewport falls back to the video size and 16:9', () => {
	const placement = pipLayout({ left: 0, top: 0, width: 960, height: 540 }, 0, 0);
	assert.deepEqual(placement.sourceRect, { left: 0, top: 0, width: 960, height: 540 });
	assert.ok(Math.abs(placement.aspectRatio - 960 / 540) < 0.001);

	assert.equal(pipLayout(null, 0, 0).aspectRatio, 16 / 9);
});
