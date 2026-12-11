import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { buildLines, rollAt } from '../src/lib/player/captionRoll.ts';
import { pickTrack, spokenLanguage, defaultCaptionRules, decideCaptions } from '../src/lib/player/captionRules.ts';
import { isPunctuationOnly, wordsFromCues } from '../src/lib/player/captionText.ts';
import { parseJson3 } from '../src/lib/player/timedText.ts';
import { audioLanguage, buildPlainManifest, originalAudioLanguage } from '../src/lib/player/plain/dash.ts';
import { isOriginalAudio } from '../src/lib/server/youtube/plainPlayer.ts';

const seg = (utf8: string, tOffsetMs?: number) => ({ utf8, ...(tOffsetMs ? { tOffsetMs } : {}) });
const texts = (source: unknown) => parseJson3(source).words.map((w) => w.text);

test('ASR segments: no space before punctuation or inside apostrophes', () => {
	const events = [
		{
			tStartMs: 0,
			segs: [seg('hello'), seg(',', 300), seg(' don', 400), seg("'t", 600), seg(' go', 700), seg('.', 900)]
		}
	];
	assert.deepEqual(texts({ events }), ['hello,', "don't", 'go.']);
});

test('ASR segments: a space the source states is kept as a word break', () => {
	const events = [{ tStartMs: 0, segs: [seg('a'), seg(' (b', 200), seg(')', 400), seg(' d', 600)] }];
	assert.deepEqual(texts({ events }), ['a', '(b)', 'd']);
});

test('>> starts a line and stays; punctuation-only cues are dropped', () => {
	const events = [
		{ tStartMs: 0, segs: [seg('yes', 0), seg(' sure', 200)] },
		{ tStartMs: 1000, segs: [seg('>>'), seg(' no', 200), seg(' way', 400)] },
		{ tStartMs: 3000, segs: [seg('-')] },
		{ tStartMs: 4000, segs: [seg('...')] }
	];
	const { words } = parseJson3({ events });
	assert.deepEqual(
		words.map((w) => w.text),
		['yes', 'sure', '>>', 'no', 'way']
	);
	assert.equal(words[2].br, true);
	const rows = rollAt(buildLines(words, { maxChars: 40 }), 1.3);
	assert.deepEqual(rows.map((r) => r.text), ['yes sure', '>> no']);
	assert.equal(isPunctuationOnly('...'), true);
	assert.equal(isPunctuationOnly('a.'), false);
});

test('a source line break starts a new line', () => {
	const events = [
		{ tStartMs: 0, segs: [seg('one', 0), seg(' two', 300)] },
		{ tStartMs: 800, segs: [seg('\n')] },
		{ tStartMs: 810, segs: [seg('three', 0), seg(' four', 300)] }
	];
	const lines = buildLines(parseJson3({ events }).words, { maxChars: 40 });
	assert.deepEqual(lines.map((l) => l.words.map((w) => w.text).join(' ')), ['one two', 'three four']);
});

test('real ASR fixture: at most two rows at any time, no space before punctuation', () => {
	const source = readFileSync(new URL('./fixtures/asr-en-real.json3.json', import.meta.url), 'utf8');
	const { words } = parseJson3(source);
	assert.ok(words.length > 20);
	for (const word of words) assert.ok(!/^[,.!?;:]/.test(word.text), word.text);
	const lines = buildLines(words, { maxChars: 32 });
	for (let t = 0; t < 120; t += 0.25) {
		const rows = rollAt(lines, t);
		assert.ok(rows.length <= 2);
		for (const row of rows) assert.ok(row.text.length <= 32 || !row.text.includes(' '), row.text);
	}
});

test('translated cues roll word by word, two lines at most', () => {
	const cues = [
		{ startTime: 0, endTime: 6, text: 'Questo è un lungo testo tradotto che non ha tempi per parola , ma deve scorrere .' },
		{ startTime: 6, endTime: 8, text: '-' },
		{ startTime: 8, endTime: 10, text: '&gt;&gt; Altro parlante' }
	];
	const words = wordsFromCues(cues);
	assert.ok(words.some((w) => w.text === 'parola,'));
	assert.ok(words.some((w) => w.text === 'scorrere.'));
	assert.ok(!words.some((w) => w.text === '-'));
	assert.equal(words.find((w) => w.text === '>>')?.br, true);
	const lines = buildLines(words, { maxChars: 24 });
	for (let t = 0; t < 10; t += 0.2) assert.ok(rollAt(lines, t).length <= 2);
	// Words appear as time passes, not all at once.
	assert.ok(rollAt(lines, 0.5)[0].text.split(' ').length < 4);
});

const track = (language_code: string, label: string, auto = false) => ({
	language_code,
	label,
	url: `https://www.youtube.com/api/timedtext?v=x&lang=${language_code}${auto ? '&kind=asr' : ''}`
});

test('spoken language comes from the original audio first', () => {
	// A dubbed Italian video: automatic captions for the Italian dub and for the English original.
	const tracks = [track('en', 'English (auto-generated)', true), track('it', 'Italian (auto-generated)', true)];
	assert.equal(spokenLanguage(tracks), 'en');
	assert.equal(spokenLanguage(tracks, 'it'), 'it');
	assert.equal(spokenLanguage(tracks, 'und'), 'en');
	assert.equal(spokenLanguage([], 'pt-BR'), 'pt');
	// The Italian rule (off) now applies to a video whose original audio is Italian.
	assert.deepEqual(decideCaptions(defaultCaptionRules, tracks, spokenLanguage(tracks, 'it')), { kind: 'off' });
});

test('captions switched on by hand offer the spoken language, never an unasked translation', () => {
	const itAuto = track('it', 'Italian (auto-generated)', true);
	const enUp = track('en', 'English');
	const itUp = track('it', 'Italian');
	assert.equal(pickTrack(defaultCaptionRules, [itAuto, enUp], 'it'), itAuto);
	assert.equal(pickTrack(defaultCaptionRules, [itAuto, itUp, enUp], 'it'), itUp);
	// The rule for the language shows a track: it wins.
	assert.equal(pickTrack(defaultCaptionRules, [enUp, itAuto], 'en'), enUp);
	// Nothing in the spoken language: the first rule that is on, then the first track.
	assert.equal(pickTrack(defaultCaptionRules, [enUp], 'de'), enUp);
	assert.equal(pickTrack(defaultCaptionRules, [track('fr', 'French')], 'de')?.language_code, 'fr');
	assert.equal(pickTrack(defaultCaptionRules, []), undefined);
});

const b64 = (text: string) => Buffer.from(text, 'latin1').toString('base64url');
const xtagsOf = (kind: string) => b64(`\n\x0b\n\x05acont\x12\x08${kind}`);

test('the original audio track is told from xtags and from its name', () => {
	assert.equal(isOriginalAudio({ xtags: xtagsOf('original') }), true);
	assert.equal(isOriginalAudio({ xtags: xtagsOf('dubbed-auto') }), false);
	assert.equal(isOriginalAudio({ audioTrack: { displayName: 'Italian original' } }), true);
	assert.equal(isOriginalAudio({ audioTrack: { displayName: 'English (United States)' } }), false);
	assert.equal(isOriginalAudio({}), false);
});

const video = {
	itag: 137,
	url: 'https://g/137',
	mimeType: 'video/mp4; codecs="avc1.4d401f"',
	bitrate: 1_000_000,
	width: 1280,
	height: 720,
	initRange: { start: 0, end: 700 },
	indexRange: { start: 701, end: 900 },
	muxed: false
};
const audio = (id: string, isDefault: boolean, isOriginal: boolean, itag: number) => ({
	itag,
	url: `https://g/${itag}`,
	mimeType: 'audio/mp4; codecs="mp4a.40.2"',
	bitrate: 128000,
	initRange: { start: 0, end: 700 },
	indexRange: { start: 701, end: 900 },
	muxed: false,
	audioTrack: { id, displayName: id, isDefault, isOriginal }
});

test('a dubbed video plays its original audio by default, whatever YouTube flags default', () => {
	const formats = [audio('en.4', true, false, 140), audio('it.10', false, true, 141)];
	assert.equal(originalAudioLanguage(formats), 'it');
	const mpd = buildPlainManifest({ formats: [video, ...formats], durationSeconds: 60, toUrl: (u) => u })!;
	const sets = mpd.split('<AdaptationSet').filter((set) => set.includes('contentType="audio"'));
	assert.equal(sets.length, 2);
	assert.ok(sets.find((set) => set.includes('lang="it"'))!.includes('value="main"'));
	assert.ok(sets.find((set) => set.includes('lang="en"'))!.includes('value="alternate"'));
});

test('without an original flag the default track stays main; one track names the language', () => {
	const formats = [audio('en.4', true, false, 140), audio('it.10', false, false, 141)];
	const mpd = buildPlainManifest({ formats: [video, ...formats], durationSeconds: 60, toUrl: (u) => u })!;
	const sets = mpd.split('<AdaptationSet').filter((set) => set.includes('contentType="audio"'));
	assert.ok(sets.find((set) => set.includes('lang="en"'))!.includes('value="main"'));
	assert.equal(originalAudioLanguage(formats), undefined);
	assert.equal(originalAudioLanguage([audio('de.4', true, false, 140)]), 'de');
	assert.equal(audioLanguage('xx'), 'xx');
});
