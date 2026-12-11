// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	digitSeekTime,
	frameDuration,
	stepPlaybackSpeed,
	toggleMuteVolume
} from '../src/lib/player/shortcuts.ts';

test('speed steps through the YouTube list', () => {
	assert.equal(stepPlaybackSpeed(1, 1), 1.25);
	assert.equal(stepPlaybackSpeed(1, -1), 0.75);
	assert.equal(stepPlaybackSpeed(0.25, -1), 0.25);
	assert.equal(stepPlaybackSpeed(2, 1), 2);
});

test('a custom speed moves to the nearest listed one', () => {
	assert.equal(stepPlaybackSpeed(1.1, 1), 1.25);
	assert.equal(stepPlaybackSpeed(1.1, -1), 1);
	assert.equal(stepPlaybackSpeed(3, 1), 3);
	assert.equal(stepPlaybackSpeed(0.1, -1), 0.1);
});

test('number keys jump to tenths of the video', () => {
	assert.equal(digitSeekTime(0, 200), 0);
	assert.equal(digitSeekTime(5, 200), 100);
	assert.equal(digitSeekTime(9, 200), 180);
	assert.equal(digitSeekTime(5, Number.NaN), 0);
	assert.equal(digitSeekTime(5, 0), 0);
});

test('frame step falls back to 30 fps', () => {
	assert.equal(frameDuration(25), 0.04);
	assert.equal(frameDuration(undefined), 1 / 30);
	assert.equal(frameDuration(0), 1 / 30);
});

test('mute toggles to silence and back', () => {
	assert.equal(toggleMuteVolume(0.6, 0.6), 0);
	assert.equal(toggleMuteVolume(0, 0.6), 0.6);
	assert.equal(toggleMuteVolume(0, 0), 0.25);
});
