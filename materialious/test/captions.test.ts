import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	decideCaptions,
	defaultCaptionRules,
	isAutoTrack,
	languageOf,
	normalizeCaptionRules,
	spokenLanguage,
	translatedUrl
} from '../src/lib/player/captionRules.ts';
import { buildLines, charsPerLine, rollAt, sameRows } from '../src/lib/player/captionRoll.ts';
import { json3Url, parseJson3, parseSrv3 } from '../src/lib/player/timedText.ts';

const json3 = {
	wireMagic: 'pb3',
	events: [
		{
			tStartMs: 1000,
			dDurationMs: 4000,
			wWinId: 1,
			segs: [
				{ utf8: 'hello', acAsrConf: 0 },
				{ utf8: ' there', tOffsetMs: 400 },
				{ utf8: ' my', tOffsetMs: 800 },
				{ utf8: ' friends', tOffsetMs: 1200 }
			]
		},
		{ tStartMs: 3000, dDurationMs: 100, wWinId: 1, aAppend: 1, segs: [{ utf8: '\n' }] },
		{
			tStartMs: 2500,
			dDurationMs: 3000,
			segs: [
				{ utf8: 'welcome' },
				{ utf8: ' to', tOffsetMs: 500 },
				{ utf8: ' the show', tOffsetMs: 900 }
			]
		},
		{ tStartMs: 9000, segs: [{ utf8: 'Plain cue' }] },
		{ tStartMs: 9500 }
	]
};

test('json3: word timings, blank segments dropped, sorted', () => {
	const result = parseJson3(JSON.stringify(json3));
	assert.equal(result.wordTimed, true);
	assert.deepEqual(
		result.words.map((w) => [w.start, w.text]),
		[
			[1, 'hello'],
			[1.4, 'there'],
			[1.8, 'my'],
			[2.2, 'friends'],
			[2.5, 'welcome'],
			[3, 'to'],
			[3.4, 'the show'],
			[9, 'Plain cue']
		]
	);
});

test('json3: a manual track has no word timing; garbage gives nothing', () => {
	const manual = parseJson3({ events: [{ tStartMs: 0, segs: [{ utf8: 'One whole cue' }] }] });
	assert.equal(manual.wordTimed, false);
	assert.equal(manual.words.length, 1);
	assert.deepEqual(parseJson3('not json'), { words: [], wordTimed: false });
	assert.deepEqual(parseJson3({}), { words: [], wordTimed: false });
});

test('srv3: segments with offsets, entities decoded', () => {
	const xml =
		'<?xml version="1.0"?><timedtext format="3"><body>' +
		'<p t="1000" d="3000" w="1"><s>it&#39;s</s><s t="300"> a &amp; b</s></p>' +
		'<p t="5000" d="1000">Just text</p></body></timedtext>';
	const result = parseSrv3(xml);
	assert.equal(result.wordTimed, true);
	assert.deepEqual(
		result.words.map((w) => [w.start, w.text]),
		[
			[1, "it's"],
			[1.3, 'a & b'],
			[5, 'Just text']
		]
	);
});

test('json3Url only rewrites YouTube timed text addresses', () => {
	const url = 'https://www.youtube.com/api/timedtext?v=abc&kind=asr&lang=en&fmt=vtt&pot=x';
	assert.match(json3Url(url)!, /fmt=json3/);
	assert.match(json3Url(url)!, /kind=asr/);
	assert.equal(json3Url('https://inv.example/api/v1/captions/abc?label=English'), undefined);
});

const words = (spec: string, step = 0.5, from = 0) =>
	spec.split(' ').map((text, i) => ({ start: from + i * step, text }));

test('roller breaks lines at the character limit and on long words', () => {
	const lines = buildLines(words('aaaa bbbb cccc dddd eeee'), { maxChars: 10 });
	assert.deepEqual(
		lines.map((l) => l.words.map((w) => w.text).join(' ')),
		['aaaa bbbb', 'cccc dddd', 'eeee']
	);
	const long = buildLines(words('supercalifragilistic ok'), { maxChars: 8 });
	assert.equal(long.length, 2);
});

test('roller shows words as spoken, previous line above, two rows at most', () => {
	const lines = buildLines(words('aaaa bbbb cccc dddd eeee ffff'), { maxChars: 10 });
	assert.deepEqual(rollAt(lines, -1), []);
	assert.deepEqual(rollAt(lines, 0), [{ key: 0, text: 'aaaa' }]);
	assert.deepEqual(rollAt(lines, 0.6), [{ key: 0, text: 'aaaa bbbb' }]);
	// Third word starts the second line; the first stays above it.
	assert.deepEqual(rollAt(lines, 1.2), [
		{ key: 0, text: 'aaaa bbbb' },
		{ key: 1, text: 'cccc' }
	]);
	// Fifth word starts the third line; the first has scrolled out.
	const rows = rollAt(lines, 2.1);
	assert.deepEqual(rows, [
		{ key: 1, text: 'cccc dddd' },
		{ key: 2, text: 'eeee' }
	]);
	assert.ok(rollAt(lines, 3).length <= 2);
});

test('roller clears after silence and does not show a stale previous line', () => {
	const first = words('one two', 0.5, 0);
	const second = words('three four', 0.5, 10);
	const lines = buildLines([...first, ...second], { maxChars: 10 });
	assert.equal(lines.length, 2);
	assert.deepEqual(rollAt(lines, 5), []);
	assert.deepEqual(rollAt(lines, 10.1), [{ key: 1, text: 'three' }]);
});

test('sameRows and charsPerLine', () => {
	assert.equal(sameRows([{ key: 1, text: 'a' }], [{ key: 1, text: 'a' }]), true);
	assert.equal(sameRows([{ key: 1, text: 'a' }], [{ key: 1, text: 'b' }]), false);
	assert.equal(charsPerLine(0, 20), 32);
	assert.equal(charsPerLine(1000, 20), 42);
	assert.equal(charsPerLine(200, 30), 16);
});

const track = (language_code: string, label: string, auto = false) => ({
	language_code,
	label,
	url: `https://www.youtube.com/api/timedtext?v=x&lang=${language_code}${auto ? '&kind=asr' : ''}`
});
const enUp = track('en', 'English');
const enAuto = track('en', 'English (auto-generated)', true);
const itAuto = track('it', 'Italian (auto-generated)', true);
const deUp = track('de', 'German');

test('language helpers', () => {
	assert.equal(languageOf('en-US'), 'en');
	assert.equal(languageOf('a.EN'), 'en');
	assert.equal(isAutoTrack(enAuto), true);
	assert.equal(isAutoTrack(enUp), false);
	assert.equal(isAutoTrack({ ...enUp, label: 'Italiano (generate automaticamente)' }), true);
	assert.equal(spokenLanguage([itAuto, enUp]), 'it');
	assert.equal(spokenLanguage([enUp, deUp]), undefined);
	assert.equal(spokenLanguage([deUp]), 'de');
});

test('default rules: Italian speech has no captions', () => {
	assert.deepEqual(decideCaptions(defaultCaptionRules, [itAuto, enUp]), { kind: 'off' });
});

test('default rules: English uploaded beats auto, auto is the fallback', () => {
	assert.deepEqual(decideCaptions(defaultCaptionRules, [enAuto, enUp, deUp]), {
		kind: 'track',
		track: enUp
	});
	assert.deepEqual(decideCaptions(defaultCaptionRules, [enAuto]), { kind: 'track', track: enAuto });
	assert.deepEqual(decideCaptions(defaultCaptionRules, [deUp]), { kind: 'off' });
	assert.deepEqual(decideCaptions(defaultCaptionRules, []), { kind: 'off' });
});

test('rules: auto preference, translate, first match wins', () => {
	const rules = normalizeCaptionRules({
		v: 1,
		rules: [
			{ match: 'de', action: 'translate', lang: 'it' },
			{ match: '*', action: 'auto', lang: 'en' }
		]
	});
	const deAuto = track('de', 'German (auto-generated)', true);
	assert.deepEqual(decideCaptions(rules, [deAuto, deUp]), {
		kind: 'translate',
		track: deAuto,
		lang: 'it'
	});
	assert.deepEqual(decideCaptions(rules, [enUp, enAuto]), { kind: 'track', track: enAuto });
	// An existing caption in the wanted language wins over a machine translation.
	const itUp = track('it', 'Italian');
	assert.deepEqual(decideCaptions(rules, [deAuto, itUp]), { kind: 'track', track: itUp });
});

test('normalize: stored string, junk entries and a missing list', () => {
	assert.deepEqual(normalizeCaptionRules(JSON.stringify(defaultCaptionRules)), defaultCaptionRules);
	assert.deepEqual(normalizeCaptionRules('{'), defaultCaptionRules);
	assert.deepEqual(normalizeCaptionRules(null), defaultCaptionRules);
	assert.deepEqual(
		normalizeCaptionRules({
			v: 1,
			rules: [
				{ match: 'IT-it', action: 'off', lang: 'xx' },
				{ match: 'fr', action: 'bogus' },
				{ match: 'fr', action: 'auto' },
				3
			]
		}),
		{ v: 1, rules: [{ match: 'it', action: 'off' }] }
	);
	assert.deepEqual(normalizeCaptionRules({ v: 1, rules: [] }), { v: 1, rules: [] });
});

test('translatedUrl sets tlang on absolute and relative addresses', () => {
	assert.match(
		translatedUrl('https://www.youtube.com/api/timedtext?v=x&lang=de', 'it'),
		/tlang=it/
	);
	assert.equal(
		translatedUrl('/api/v1/captions/x?label=German', 'it'),
		'/api/v1/captions/x?label=German&tlang=it'
	);
});

import {
	chapterIndexAt,
	nextChapterTime,
	previousChapterTime
} from '../src/lib/player/chapters.ts';

const chapters = [
	{ title: 'Intro', time: 0 },
	{ title: 'Setup', time: 60 },
	{ title: 'Build', time: 180 }
];

test('chapter index and next chapter', () => {
	assert.equal(chapterIndexAt(chapters, 0), 0);
	assert.equal(chapterIndexAt(chapters, 59.9), 0);
	assert.equal(chapterIndexAt(chapters, 60), 1);
	assert.equal(chapterIndexAt(chapters, 900), 2);
	assert.equal(chapterIndexAt([{ title: 'Late', time: 10 }], 5), -1);
	assert.equal(nextChapterTime(chapters, 5), 60);
	assert.equal(nextChapterTime(chapters, 61), 180);
	assert.equal(nextChapterTime(chapters, 200), undefined);
	assert.equal(nextChapterTime([{ title: 'Late', time: 10 }], 5), 10);
});

test('previous chapter restarts the current one after a few seconds', () => {
	assert.equal(previousChapterTime(chapters, 100), 60);
	assert.equal(previousChapterTime(chapters, 61), 0);
	assert.equal(previousChapterTime(chapters, 2), 0);
	assert.equal(previousChapterTime(chapters, 183), 60);
	assert.equal(previousChapterTime(chapters, 190), 180);
	assert.equal(previousChapterTime([], 5), 0);
});

import { appendNew, hasMoreRelated } from '../src/lib/related.ts';

test('related list: dedupe on append and the Show more rule', () => {
	const v = (videoId: string) => ({ videoId }) as never;
	assert.deepEqual(
		appendNew([v('a'), v('b')], [v('b'), v('c'), v('c')]).map(
			(x: { videoId: string }) => x.videoId
		),
		['c']
	);
	assert.equal(hasMoreRelated(30, 20, false, false), true);
	assert.equal(hasMoreRelated(20, 20, false, false), false);
	assert.equal(hasMoreRelated(20, 20, true, false), true);
	assert.equal(hasMoreRelated(20, 20, true, true), false);
});

import { readFileSync } from 'node:fs';

test('fixture: a whole automatic track rolls in two rows of at most 40 characters', () => {
	const source = readFileSync(new URL('./fixtures/asr-en.json3.json', import.meta.url), 'utf8');
	const { words, wordTimed } = parseJson3(source);
	assert.equal(wordTimed, true);
	assert.ok(words.length > 150);
	const lines = buildLines(words, { maxChars: 40 });
	for (let t = 0; t < 85; t += 0.25) {
		const rows = rollAt(lines, t);
		assert.ok(rows.length <= 2, `rows at ${t}`);
		for (const row of rows) assert.ok(row.text.length <= 40, `row length at ${t}`);
	}
	// Mid-sentence there are two rows and the lower one is still being spoken.
	const mid = rollAt(lines, words[12].start + 0.01);
	assert.equal(mid.length, 2);
	assert.ok(mid[1].text.endsWith(words[12].text));
});

test('recorded YouTube track: word offsets, rolling rows at the times seen live', () => {
	const source = readFileSync(
		new URL('./fixtures/asr-en-real.json3.json', import.meta.url),
		'utf8'
	);
	const { words, wordTimed } = parseJson3(source);
	assert.equal(wordTimed, true);
	assert.ok(words.length > 40);
	const lines = buildLines(words, { maxChars: 42 });
	for (let t = 0; t < 45; t += 0.2) {
		const rows = rollAt(lines, t);
		assert.ok(rows.length <= 2);
		for (const row of rows) assert.ok(row.text.length <= 42, `row length at ${t}`);
	}
	const at10 = rollAt(lines, 10.2).map((row) => row.text);
	assert.ok(at10.join(' ').includes('this program is brought to you by'));
});
