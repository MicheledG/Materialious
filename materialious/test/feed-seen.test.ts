import assert from 'node:assert/strict';
import test from 'node:test';
import { ageOfText } from '../src/lib/feed/engine/age.ts';
import { addSeen, SEEN_DAYS, SEEN_MAX, seenCounts, type Seen } from '../src/lib/feed/seen.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 22);

test('showings add up and are forgotten after two weeks', () => {
	let seen: Seen = addSeen({}, ['a', 'b'], NOW);
	seen = addSeen(seen, ['a'], NOW);
	assert.deepEqual(seenCounts(seen, NOW), { a: 2, b: 1 });
	const later = NOW + (SEEN_DAYS + 1) * DAY;
	assert.deepEqual(seenCounts(seen, later), {});
	assert.deepEqual(Object.keys(addSeen(seen, ['c'], later)), ['c']);
});

test('the store keeps a bounded number of videos, the latest', () => {
	const seen = addSeen(
		addSeen({}, ['old'], NOW - DAY),
		Array.from({ length: SEEN_MAX }, (_, i) => `v${i}`),
		NOW
	);
	assert.equal(Object.keys(seen).length, SEEN_MAX);
	assert.equal(seen.old, undefined);
});

test('ages in words, English and Italian', () => {
	const cases: [string, number | null][] = [
		['3h ago', DAY / 8],
		['1 day ago', DAY],
		['2w ago', 14 * DAY],
		['4 months ago', 120 * DAY],
		['1y ago', 365 * DAY],
		['Streamed 2 days ago', 2 * DAY],
		['3 giorni fa', 3 * DAY],
		["un'ora fa", DAY / 24],
		['un giorno fa', DAY],
		['5 mesi fa', 150 * DAY],
		['Premieres 12/25/26', null],
		['', null]
	];
	for (const [text, age] of cases) assert.equal(ageOfText(text), age, text);
	assert.equal(ageOfText(undefined), null);
});
