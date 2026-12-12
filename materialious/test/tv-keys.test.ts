// What a key of a Samsung remote means to the TV interface (src/lib/tv/keys.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { tvKey } from '../src/lib/tv/keys.js';

test('the arrows and OK', () => {
	assert.equal(tvKey({ keyCode: 38 }), 'up');
	assert.equal(tvKey({ keyCode: 40 }), 'down');
	assert.equal(tvKey({ keyCode: 37 }), 'left');
	assert.equal(tvKey({ keyCode: 39 }), 'right');
	assert.equal(tvKey({ keyCode: 13 }), 'ok');
	assert.equal(tvKey({ key: 'ArrowLeft' }), 'left');
	assert.equal(tvKey({ key: 'Enter' }), 'ok');
});

test('OK on older firmware', () => {
	assert.equal(tvKey({ keyCode: 29443 }), 'ok');
	assert.equal(tvKey({ keyCode: 65376 }), 'ok');
});

test('the remote Back key is 10009; Escape and Backspace stand in for it on a desktop', () => {
	assert.equal(tvKey({ keyCode: 10009 }), 'back');
	assert.equal(tvKey({ key: 'XF86Back' }), 'back');
	assert.equal(tvKey({ key: 'Escape' }), 'back');
	assert.equal(tvKey({ key: 'Backspace' }), 'back');
});

test('the media keys a package has to register', () => {
	assert.equal(tvKey({ keyCode: 10252 }), 'playpause');
	assert.equal(tvKey({ keyCode: 415 }), 'play');
	assert.equal(tvKey({ keyCode: 19 }), 'pause');
	assert.equal(tvKey({ keyCode: 413 }), 'stop');
	assert.equal(tvKey({ keyCode: 417 }), 'forward');
	assert.equal(tvKey({ keyCode: 412 }), 'rewind');
	assert.equal(tvKey({ key: 'MediaPlayPause' }), 'playpause');
});

test('any other key is none', () => {
	assert.equal(tvKey({ keyCode: 65 }), undefined);
	assert.equal(tvKey({ key: 'a' }), undefined);
	assert.equal(tvKey({}), undefined);
});

test('the remote menu keys open the actions of a card', () => {
	assert.equal(tvKey({ keyCode: 10135 }), 'menu');
	assert.equal(tvKey({ keyCode: 10133 }), 'menu');
	assert.equal(tvKey({ key: 'ContextMenu' }), 'menu');
});
