// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recalledScroll, rememberScroll, restoreScroll, scrollKey } from '../src/lib/newui/scrollMemory.ts';

test('a position is remembered per address, search included', () => {
	rememberScroll(scrollKey({ pathname: '/subscriptions', search: '' }), 1200);
	rememberScroll(scrollKey({ pathname: '/search/a', search: '?x=1' }), 300);
	assert.equal(recalledScroll('/subscriptions'), 1200);
	assert.equal(recalledScroll('/search/a?x=1'), 300);
	assert.equal(recalledScroll('/search/a'), 0);
});

test('restoring to the top is immediate', () => {
	const element = { scrollTop: 500 } as HTMLElement;
	restoreScroll(element, 0);
	assert.equal(element.scrollTop, 0);
});

test('restoring waits for the content to be tall enough', async () => {
	let height = 100;
	const element = {
		_top: 0,
		get scrollTop() {
			return Math.min(this._top, height);
		},
		set scrollTop(value: number) {
			this._top = value;
		}
	} as unknown as HTMLElement;
	restoreScroll(element, 800);
	assert.equal(element.scrollTop, 100);
	height = 2000;
	await new Promise((resolve) => setTimeout(resolve, 250));
	assert.equal(element.scrollTop, 800);
});
