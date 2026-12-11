// The page asks the plain clients before its own WEB /player: a walled WEB
// client is the case the plain clients exist for. Guards the order in source.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/lib/api/youtubejs/video.ts', import.meta.url), 'utf8');

test('getVideoPageYTjs asks the plain clients before its own /player and any token mint', () => {
	const page = source.slice(source.indexOf('export async function getVideoPageYTjs'));
	const plain = page.indexOf('await askPlain(');
	const webPlayer = page.indexOf('fetchPlayerResponseWithRetry(');
	assert.ok(plain > 0, 'askPlain is called');
	assert.ok(plain < webPlayer, 'plain is asked first');
	assert.equal(page.slice(0, webPlayer).includes('mintPoTokenForVideo('), false);
});

test('continueVideoPlayerYTjs uses a plain answer before the SABR checks and the mint', () => {
	const cont = source.slice(source.indexOf('export async function continueVideoPlayerYTjs'));
	const plain = cont.indexOf('plainPlaybackFrom(');
	assert.ok(plain > 0);
	assert.ok(plain < cont.indexOf('YouTube returned no playable streams'));
	assert.ok(plain < cont.indexOf('await mintPoTokenForVideo('));
});
