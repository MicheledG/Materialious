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

test('the words before a date are said in the words of the reader', () => {
	const t = (key: string, options?: Record<string, unknown>) => `${key} ${options?.date}`;
	assert.equal(translatedAge('Premiered Mar 3, 2024', 'it', t), 'newUi.premieredOn 3 mar 2024');
	assert.equal(translatedAge('Premieres 3/4/2027', 'it', t), 'newUi.premieresOn 4 mar 2027');
	assert.equal(
		translatedAge('Streamed live on Mar 3, 2024', 'it', t),
		'newUi.streamedLiveOn 3 mar 2024'
	);
	assert.match(
		translatedAge('Scheduled for 12/27/26, 6:00 PM', 'it', t),
		/^newUi\.scheduledFor 27 dic 2026.*18:00$/
	);
	assert.equal(translatedAge('Premiered 3 hours ago', 'it', t), '3 ore fa');
	assert.equal(translatedAge('Premieres in 5 days', 'it', t), 'Premieres in 5 days');
	assert.equal(
		videoAge({ publishedText: 'Premiered Mar 3, 2024' }, 'it', 0, t).slice(0, 5),
		'newUi'
	);
});
