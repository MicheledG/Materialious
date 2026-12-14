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

import { mediaPositionState } from '../src/lib/player/shortcuts.ts';

test('lock-screen position state is clamped and refuses live or unknown durations', () => {
	assert.deepEqual(mediaPositionState(100, 30, 1.5), {
		duration: 100,
		position: 30,
		playbackRate: 1.5
	});
	assert.equal(mediaPositionState(100, 130, 1)?.position, 100);
	assert.equal(mediaPositionState(100, -4, 1)?.position, 0);
	assert.equal(mediaPositionState(100, 5, 0)?.playbackRate, 1);
	assert.equal(mediaPositionState(Infinity, 5, 1), null);
	assert.equal(mediaPositionState(NaN, 5, 1), null);
	assert.equal(mediaPositionState(0, 0, 1), null);
});

import { speedKeyDirection } from '../src/lib/player/shortcuts.ts';

test('the speed keys are the characters > and <, on any layout', () => {
	// US: Shift+. and Shift+, arrive as the characters.
	assert.equal(speedKeyDirection({ key: '>' }), 1);
	assert.equal(speedKeyDirection({ key: '<' }), -1);
	// Italian: the key beside left Shift types < and, with Shift, >; both reach us as characters.
	assert.equal(speedKeyDirection({ key: '<', ctrlKey: false }), -1);
	// A bare . or , is the frame step, and Shift+. on a layout that types : is not a speed key.
	assert.equal(speedKeyDirection({ key: '.' }), null);
	assert.equal(speedKeyDirection({ key: ',' }), null);
	assert.equal(speedKeyDirection({ key: ':' }), null);
	// Other combinations are not ours.
	assert.equal(speedKeyDirection({ key: '>', ctrlKey: true }), null);
	assert.equal(speedKeyDirection({ key: '<', metaKey: true }), null);
});

test('Shift on the physical period or comma key steps the speed even with the unshifted character', () => {
	assert.equal(speedKeyDirection({ key: '.', code: 'Period', shiftKey: true }), 1);
	assert.equal(speedKeyDirection({ key: ',', code: 'Comma', shiftKey: true }), -1);
	assert.equal(speedKeyDirection({ key: '.', code: 'Period', shiftKey: false }), null);
	// Italian Shift+. types a colon.
	assert.equal(speedKeyDirection({ key: ':', code: 'Period', shiftKey: true }), null);
});
