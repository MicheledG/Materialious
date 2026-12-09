import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isTizenBackKey } from '../src/lib/tizen/keys.ts';

test('the remote reports Back as keyCode 10009 or XF86Back', () => {
	assert.equal(isTizenBackKey({ keyCode: 10009 }), true);
	assert.equal(isTizenBackKey({ key: 'XF86Back' }), true);
	assert.equal(isTizenBackKey({ keyCode: 8, key: 'Backspace' }), false);
	assert.equal(isTizenBackKey({ keyCode: 27, key: 'Escape' }), false);
});

test('only the four arrows are directions', async () => {
	const { arrowKeyCode } = await import('../src/lib/tizen/spatial.ts');
	assert.equal(arrowKeyCode({ keyCode: 37 }), 37);
	assert.equal(arrowKeyCode({ key: 'ArrowDown' }), 40);
	assert.equal(arrowKeyCode({ keyCode: 13, key: 'Enter' }), undefined);
	assert.equal(arrowKeyCode({ keyCode: 10009 }), undefined);
});

test('OK is Enter, Select or the Samsung codes, with or without a key name', async () => {
	const { isTizenSelectKey } = await import('../src/lib/tizen/keys.ts');
	assert.equal(isTizenSelectKey({ keyCode: 13, key: '' }), true);
	assert.equal(isTizenSelectKey({ keyCode: 29443 }), true);
	assert.equal(isTizenSelectKey({ keyCode: 65376 }), true);
	assert.equal(isTizenSelectKey({ key: 'Select' }), true);
	assert.equal(isTizenSelectKey({ keyCode: 38, key: 'ArrowUp' }), false);
});

test('media keys are told apart by name or code', async () => {
	const { tizenMediaKey } = await import('../src/lib/tizen/keys.ts');
	assert.equal(tizenMediaKey({ keyCode: 10252 }), 'MediaPlayPause');
	assert.equal(tizenMediaKey({ keyCode: 417 }), 'MediaFastForward');
	assert.equal(tizenMediaKey({ key: 'MediaRewind' }), 'MediaRewind');
	assert.equal(tizenMediaKey({ keyCode: 13 }), undefined);
});
