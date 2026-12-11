// The page asks the plain clients before its own WEB /player: a walled WEB
// client is the case the plain clients exist for. Guards the order in source.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/lib/api/youtubejs/video.ts', import.meta.url), 'utf8');

test('getVideoPageYTjs asks the plain clients first and together with its own /player and /next', () => {
	const from = source.indexOf('export async function getVideoPageYTjs');
	const page = source.slice(from, source.indexOf('function safeLocalStorage'));
	const plain = page.indexOf('askPlain(');
	const webPlayer = page.indexOf('fetchPlayerResponseWithRetry(');
	assert.ok(plain > 0, 'askPlain is called');
	assert.ok(plain < webPlayer, 'plain is asked first');
	// Nothing is awaited between asking plain and starting the page's own requests...
	assert.equal(page.slice(plain, webPlayer).includes('await askPlain'), false);
	// ...the three answers are awaited together, so none waits for another...
	assert.match(page, /Promise\.all\(\[plainRequest, playerRequest, nextRequest\]\)/);
	// ...and a token mint is never awaited before the page's responses are in.
	// (a mint inside a `.then` callback runs beside the requests, it is not a step of the function)
	assert.equal(/^\t[^\t\n][^\n]*await mintPoTokenForVideo\(/m.test(page), false);
});

test('a plain video does not wait for its caption token', () => {
	const result = source.slice(source.indexOf('async function plainPlaybackResult'));
	const body = result.slice(0, result.indexOf('export async function continueVideoPlayerYTjs'));
	assert.equal(/^\t[^\t\n][^\n]*await mintPoTokenForVideo\(/m.test(body), false);
	assert.equal(/^\tconst [^\n]*await [^\n]*captionToken/m.test(body), false);
	assert.match(body, /captionsReady/);
});

test('continueVideoPlayerYTjs uses a plain answer before the SABR checks and the mint', () => {
	const cont = source.slice(source.indexOf('export async function continueVideoPlayerYTjs'));
	const plain = cont.indexOf('plainPlaybackFrom(');
	assert.ok(plain > 0);
	assert.ok(plain < cont.indexOf('YouTube returned no playable streams'));
	assert.ok(plain < cont.indexOf('await mintPoTokenForVideo('));
});
