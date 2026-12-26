import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agoText, translatedAge, videoAge } from '../src/lib/age.ts';

const DAY = 86_400_000;

test('an age is counted in whole units, in the language of the reader', () => {
	assert.equal(agoText(400, 'en'), '1 second ago');
	assert.equal(agoText(26 * 3_600_000, 'en'), '1 day ago');
	assert.equal(agoText(20 * DAY, 'en'), '2 weeks ago');
	assert.equal(agoText(20 * DAY, 'it'), '2 settimane fa');
	assert.equal(agoText(400 * DAY, 'it'), '1 anno fa');
});

test('the words of the server are said in the language of the reader, the rest of them stays', () => {
	assert.equal(translatedAge('3 months ago', 'it'), '3 mesi fa');
	assert.equal(translatedAge('1 day ago (edited)', 'it'), '1 giorno fa (edited)');
	assert.equal(translatedAge('Streamed 2 weeks ago', 'it'), '2 settimane fa');
	assert.equal(translatedAge('Dec 24, 2026', 'it'), 'Dec 24, 2026');
	assert.equal(translatedAge('', 'it'), '');
});

test('a video tells its age by its date, else by the words of its list', () => {
	const now = Date.parse('2026-12-26T00:00:00Z');
	const seconds = now / 1000;
	assert.equal(videoAge({ published: seconds - 3 * 86400 }, 'it', now), '3 giorni fa');
	assert.equal(videoAge({ published: '2026-12-25T00:00:00Z' }, 'en', now), '1 day ago');
	assert.equal(videoAge({ published: 0, publishedText: '5 years ago' }, 'it', now), '5 anni fa');
	assert.equal(videoAge({}, 'it', now), '');
});
