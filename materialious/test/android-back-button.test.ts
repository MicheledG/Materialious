// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { closeTopmostDialog } from '../src/lib/android/backButton.ts';

function fakeRoot(dialogs: { id: string; close: () => void }[]) {
	return { querySelectorAll: () => dialogs };
}

test('with no open dialog the back button is left to navigation', () => {
	const toggled: string[] = [];
	assert.equal(
		closeTopmostDialog(fakeRoot([]), (selector) => toggled.push(selector)),
		false
	);
	assert.deepEqual(toggled, []);
});

test('the most recently opened dialog is closed through the UI library', () => {
	const toggled: string[] = [];
	const closed = closeTopmostDialog(
		fakeRoot([
			{ id: 'dialog-settings', close: () => assert.fail('native close used') },
			{ id: 'dialog-queue', close: () => assert.fail('native close used') }
		]),
		(selector) => toggled.push(selector)
	);
	assert.equal(closed, true);
	assert.deepEqual(toggled, ['#dialog-queue']);
});

test('a dialog without an id is closed natively', () => {
	let closed = false;
	const handled = closeTopmostDialog(fakeRoot([{ id: '', close: () => (closed = true) }]), () =>
		assert.fail('toggle used')
	);
	assert.equal(handled, true);
	assert.equal(closed, true);
});
