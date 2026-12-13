// Run with: node --test test/
// The golden vectors in src/lib/feed/engine/vectors are shared with the
// native Android port: both suites must produce the same output.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { test } from 'node:test';

import { DAY_MS, MAX_CHANNELS, MAX_PROFILE_BYTES } from '../src/lib/feed/engine/constants.ts';
import {
	canonicalJson,
	emptyProfile,
	joinChunks,
	mergeProfiles,
	parseProfile,
	serializeProfile,
	setPriority,
	splitChunks,
	type Profile
} from '../src/lib/feed/engine/profile.ts';
import { rank, type Candidate } from '../src/lib/feed/engine/rank.ts';
import { runVector, type VectorFile } from '../src/lib/feed/engine/runVector.ts';
import { ImpressionTracker, recordWatch } from '../src/lib/feed/engine/signals.ts';
import {
	classifyTakeoutPath,
	importTakeoutZip,
	parseCsv,
	parseLikedVideos,
	parseSubscriptions,
	parseWatchHistory
} from '../src/lib/feed/engine/takeout.ts';

const dir = new URL('../src/lib/feed/engine/vectors/', import.meta.url);

/** Deep equality with 1e-5 tolerance on numbers (scores are rounded to 6 decimals). */
function assertClose(actual: unknown, expected: unknown, path = '$') {
	if (typeof expected === 'number' && typeof actual === 'number') {
		assert.ok(Math.abs(actual - expected) <= 1e-5, `${path}: ${actual} != ${expected}`);
	} else if (Array.isArray(expected)) {
		assert.ok(Array.isArray(actual), `${path}: not an array`);
		assert.equal((actual as unknown[]).length, expected.length, `${path}: length`);
		expected.forEach((e, i) => assertClose((actual as unknown[])[i], e, `${path}[${i}]`));
	} else if (expected && typeof expected === 'object') {
		assert.ok(actual && typeof actual === 'object', `${path}: not an object`);
		assert.deepEqual(
			Object.keys(actual as object).sort(),
			Object.keys(expected).sort(),
			`${path}: keys`
		);
		for (const k of Object.keys(expected)) {
			assertClose(
				(actual as Record<string, unknown>)[k],
				(expected as Record<string, unknown>)[k],
				`${path}.${k}`
			);
		}
	} else assert.equal(actual, expected, path);
}

const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
test('there are at least 8 golden vectors', () => assert.ok(files.length >= 8));
for (const file of files) {
	test(`vector ${file}`, () => {
		const v = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as VectorFile;
		assertClose(JSON.parse(JSON.stringify(runVector(v.case))), v.expected);
	});
}

/* ---- behaviour the vectors only imply ---- */
const NOW = Date.UTC(2026, 11, 10, 12);
const cand = (
	id: string,
	ch: string,
	hours: number,
	extra: Partial<Candidate> = {}
): Candidate => ({
	videoId: id,
	title: `title ${id}`,
	channelId: ch,
	publishedMs: NOW - hours * 3_600_000,
	lengthSeconds: 600,
	isLive: false,
	isShort: false,
	source: 'subscription',
	...extra
});

test('hard rules: at most 2 per channel in the first 20, never two in a row when avoidable', () => {
	const list: Candidate[] = [];
	for (let i = 0; i < 15; i++) list.push(cand(`a${i}`, 'chA', 1 + i));
	for (let i = 0; i < 30; i++) list.push(cand(`b${i}`, `chB${i % 15}`, 3 + i));
	const out = rank(list, emptyProfile(), { now: NOW, discovery: 0, limit: 40 });
	const first = out.slice(0, 20);
	for (const ch of new Set(first.map((i) => i.channelId))) {
		assert.ok(first.filter((i) => i.channelId === ch).length <= 2, ch);
	}
	for (let i = 1; i < 40; i++) assert.notEqual(out[i].channelId, out[i - 1].channelId);
});

test('ties break by video id and the result is stable across runs', () => {
	const list = ['z', 'm', 'a'].map((id, i) => cand(id, `ch${i}`, 5));
	const a = rank(list, emptyProfile(), { now: NOW, discovery: 0 });
	const b = rank([...list].reverse(), emptyProfile(), { now: NOW, discovery: 0 });
	assert.deepEqual(a, b);
	assert.deepEqual(
		a.map((i) => i.videoId),
		['a', 'm', 'z']
	);
});

test('never priority and discovery 0 drop their candidates', () => {
	const p = setPriority(emptyProfile(), 'chN', 'never', NOW);
	const out = rank(
		[cand('x', 'chN', 1), cand('y', 'chY', 1), cand('t', 'chT', 1, { source: 'trending' })],
		p,
		{ now: NOW, discovery: 0 }
	);
	assert.deepEqual(
		out.map((i) => i.videoId),
		['y']
	);
});

/* ---- profile ---- */
test('merge is commutative, associative and idempotent', () => {
	const mk = (dev: string, ch: string) =>
		recordWatch(emptyProfile(), dev, NOW - DAY_MS, {
			channelId: ch,
			title: 'some title words',
			watchedSeconds: 100,
			durationSeconds: 200
		});
	const a = mk('d1', 'c1');
	const b = mk('d2', 'c1');
	const c = setPriority(mk('d3', 'c2'), 'c1', 'more', NOW);
	const j = (p: Profile) => canonicalJson(p);
	assert.equal(j(mergeProfiles(a, b)), j(mergeProfiles(b, a)));
	assert.equal(j(mergeProfiles(mergeProfiles(a, b), c)), j(mergeProfiles(a, mergeProfiles(b, c))));
	assert.equal(j(mergeProfiles(a, a)), j(a));
});

function bigProfile(devices: string[]): Profile {
	const p = emptyProfile();
	for (let i = 0; i < 800; i++) {
		const id = `UC${String(i).padStart(22, 'x')}`;
		p.channels[id] = {};
		for (const d of devices) p.channels[id][d] = [12.345, 11.5, 1.25, 20800, 29940000, 1234, 321];
	}
	for (let i = 0; i < 500; i++) {
		p.topics[`topicword${i}`] = Object.fromEntries(devices.map((d) => [d, [4.25, 29940000]]));
	}
	return p;
}

test('a profile stays under 64 KB: 500 channels fit with one device, the budget trims more', () => {
	const one = serializeProfile(bigProfile(['d1']), NOW);
	assert.ok(one.length <= MAX_PROFILE_BYTES);
	const back = parseProfile(one);
	assert.equal(Object.keys(back.channels).length, MAX_CHANNELS);
	assert.equal(Object.keys(back.topics).length, 300);

	const three = serializeProfile(bigProfile(['d1', 'd2', 'd3']), NOW);
	assert.ok(three.length <= MAX_PROFILE_BYTES && three.length < 64 * 1024);
	assert.ok(Object.keys(parseProfile(three).channels).length > 100);

	const chunks = splitChunks(three);
	assert.ok(chunks.every((c) => c.length <= 2000));
	assert.equal(joinChunks(chunks), three);
	assert.ok(/^[\x20-\x7e]*$/.test(three));
});

/* ---- signals ---- */
test('impression needs 50 % visible for 1 s, once per session', () => {
	const t = new ImpressionTracker();
	assert.equal(t.report('v', 0.6, 0), false);
	assert.equal(t.report('v', 0.4, 500), false);
	assert.equal(t.report('v', 0.6, 600), false);
	assert.equal(t.report('v', 0.9, 1599), false);
	assert.equal(t.report('v', 0.9, 1600), true);
	assert.equal(t.report('v', 0.9, 5000), false);
});

/* ---- Takeout ---- */
test('csv parser handles quotes, CRLF and BOM', () => {
	assert.deepEqual(parseCsv('﻿a,"b,""c""",d\r\n\r\ne,f,\n'), [
		['a', 'b,"c"', 'd'],
		['e', 'f', '']
	]);
});

test('subscriptions and liked playlists are detected by shape, not header', () => {
	const id = 'UC' + 'q'.repeat(22);
	const subs = parseSubscriptions(
		`ID del canale,URL del canale,Titolo\n${id},http://www.youtube.com/channel/${id},"Un, canale"\n`
	);
	assert.deepEqual(subs, [{ channelId: id, title: 'Un, canale' }]);
	const liked = parseLikedVideos(
		'ID video,Data e ora di creazione\nabcdefghijk,2024-01-02T03:04:05+00:00\n'
	);
	assert.deepEqual(liked, [
		{ videoId: 'abcdefghijk', at: Date.parse('2024-01-02T03:04:05+00:00') }
	]);
	assert.deepEqual(parseLikedVideos('abcdefghijk\n'), [{ videoId: 'abcdefghijk', at: null }]);
});

test('an unknown-locale watch verb is stripped when every channel shares it', () => {
	const mk = (i: number) => ({
		title: `Mirado Video number ${i}`,
		titleUrl: `https://www.youtube.com/watch?v=${String(i).padStart(11, 'a')}`,
		subtitles: [
			{ name: 'c', url: `https://www.youtube.com/channel/UC${String(i % 4).padStart(22, 'x')}` }
		],
		time: '2024-01-01T00:00:00Z'
	});
	const out = parseWatchHistory(JSON.stringify([1, 2, 3, 4, 5, 6].map(mk)));
	assert.equal(out[0].title, 'Video number 1');
});

test('classifyTakeoutPath knows English and Italian layouts', () => {
	const base = 'Takeout/YouTube and YouTube Music';
	assert.equal(classifyTakeoutPath(`${base}/history/watch-history.json`), 'watchHistory');
	assert.equal(classifyTakeoutPath(`${base}/history/search-history.json`), null);
	assert.equal(classifyTakeoutPath(`${base}/subscriptions/subscriptions.csv`), 'subscriptions');
	assert.equal(
		classifyTakeoutPath(`Takeout/YouTube e YouTube Music/iscrizioni/iscrizioni.csv`),
		'subscriptions'
	);
	assert.equal(classifyTakeoutPath(`${base}/playlists/Liked videos.csv`), 'liked');
	assert.equal(
		classifyTakeoutPath(`Takeout/YouTube e YouTube Music/playlist/Video piaciuti-video.csv`),
		'liked'
	);
	assert.equal(classifyTakeoutPath(`${base}/playlists/Watch later-videos.csv`), null);
});

function buildZip(entries: [string, string, boolean][]): Uint8Array {
	const parts: Buffer[] = [];
	const central: Buffer[] = [];
	let offset = 0;
	for (const [name, text, deflate] of entries) {
		const raw = Buffer.from(text);
		const data = deflate ? deflateRawSync(raw) : raw;
		const nameB = Buffer.from(name);
		const lh = Buffer.alloc(30);
		lh.writeUInt32LE(0x04034b50, 0);
		lh.writeUInt16LE(deflate ? 8 : 0, 8);
		lh.writeUInt32LE(data.length, 18);
		lh.writeUInt32LE(raw.length, 22);
		lh.writeUInt16LE(nameB.length, 26);
		parts.push(lh, nameB, data);
		const ch = Buffer.alloc(46);
		ch.writeUInt32LE(0x02014b50, 0);
		ch.writeUInt16LE(deflate ? 8 : 0, 10);
		ch.writeUInt32LE(data.length, 20);
		ch.writeUInt32LE(raw.length, 24);
		ch.writeUInt16LE(nameB.length, 28);
		ch.writeUInt32LE(offset, 42);
		central.push(ch, nameB);
		offset += 30 + nameB.length + data.length;
	}
	const cd = Buffer.concat(central);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(cd.length, 12);
	end.writeUInt32LE(offset, 16);
	return new Uint8Array(Buffer.concat([...parts, cd, end]));
}

test('a whole Takeout zip (deflated and stored entries) is imported', async () => {
	const id = 'UC' + 'w'.repeat(22);
	const history = JSON.stringify([
		{
			header: 'YouTube',
			title: 'Watched Rust async runtime',
			titleUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
			subtitles: [{ name: 'Rusty', url: `https://www.youtube.com/channel/${id}` }],
			time: '2026-12-01T00:00:00Z'
		}
	]);
	const zip = buildZip([
		['Takeout/YouTube and YouTube Music/history/watch-history.json', history, true],
		[
			'Takeout/YouTube and YouTube Music/subscriptions/subscriptions.csv',
			`Channel ID,Channel URL,Channel title\n${id},x,Rusty\n`,
			false
		],
		['Takeout/YouTube and YouTube Music/videos/huge.mp4', 'not read', true]
	]);
	const seed = await importTakeoutZip(zip, NOW);
	assert.equal(seed.stats.historyEntries, 1);
	assert.deepEqual(seed.subscribedChannelIds, [id]);
	assert.ok(seed.profile.topics['rust']);
});
