import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyBelongsToPage } from '../src/lib/player/pageKeys.ts';

// A focused element that matches the selectors naming any of `matches`.
const on = (...matches: string[]) => ({
	closest: (selector: string) =>
		selector.split(', ').some((part) => matches.includes(part)) ? {} : null
});
const key = (value: string, target: unknown = on()) => ({ key: value, target });

test('the mini player leaves scrolling and button keys to the page', () => {
	for (const value of [' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'Home', 'End'])
		assert.ok(keyBelongsToPage(key(value), true), value);
	assert.ok(!keyBelongsToPage(key('k'), true));
});

test('on the watch page the keys move the video unless a control takes them', () => {
	assert.ok(!keyBelongsToPage(key(' '), false));
	assert.ok(!keyBelongsToPage(key('ArrowUp'), false));
	assert.ok(keyBelongsToPage(key(' ', on('button')), false));
	assert.ok(!keyBelongsToPage(key('ArrowUp', on('button')), false));
	assert.ok(keyBelongsToPage(key('ArrowDown', on('[role="menuitem"]')), false));
	assert.ok(keyBelongsToPage(key('ArrowLeft', on('[role="tab"]')), false));
});
