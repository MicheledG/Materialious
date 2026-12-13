import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	candidate,
	freshness,
	defaultRankOptions,
	keepingPrefix,
	noSignals,
	rankHome,
	type RankCandidate,
	type RankOptions,
	type RankSignals
} from '../src/lib/home/homeRanker.js';

const now = 10_000_000;
const hour = 3600;
const day = 24 * hour;

const sub = (
	id: string,
	channel: string,
	ageSeconds = hour,
	extra: Partial<RankCandidate> = {}
): RankCandidate => candidate(id, channel, { publishedSeconds: now - ageSeconds, ...extra });
const rec = (id: string, channel: string): RankCandidate =>
	candidate(id, channel, { recommended: true });

function ids(
	subs: RankCandidate[],
	recs: RankCandidate[] = [],
	signals: RankSignals = noSignals(),
	options: Partial<RankOptions> = {}
): string[] {
	return rankHome(subs, recs, now, signals, options).map((c) => c.videoId);
}
const signals = (partial: Partial<Record<keyof RankSignals, string[]>>): RankSignals => ({
	...noSignals(),
	...Object.fromEntries(Object.entries(partial).map(([k, v]) => [k, new Set(v)]))
});

test('a fresh video outranks an old one', () => {
	assert.deepEqual(ids([sub('old', 'A', 10 * day), sub('new', 'B', hour)]), ['new', 'old']);
});

test('the half life is three days', () => {
	assert.ok(Math.abs(freshness(sub('a', 'A', 3 * day), now, defaultRankOptions) - 0.5) < 1e-9);
});

test('a prolific channel is capped at two in the first twenty slots', () => {
	const flood = Array.from({ length: 30 }, (_, i) =>
		sub(`dazn${i + 1}`, 'DAZN', (hour * (i + 1)) / 10)
	);
	const others = Array.from({ length: 25 }, (_, i) =>
		sub(`o${i + 1}`, `C${i + 1}`, 10 * day + hour * (i + 1))
	);
	const top = ids([...flood, ...others]).slice(0, 20);
	assert.equal(top.filter((id) => id.startsWith('dazn')).length, 2);
});

test('the surplus of a prolific channel is not lost', () => {
	const flood = Array.from({ length: 30 }, (_, i) =>
		sub(`dazn${i + 1}`, 'DAZN', (hour * (i + 1)) / 10)
	);
	const others = Array.from({ length: 25 }, (_, i) =>
		sub(`o${i + 1}`, `C${i + 1}`, day + hour * (i + 1))
	);
	assert.equal(ids([...flood, ...others]).length, 55);
});

test('two in a row never share a channel while another channel is left', () => {
	const subs = [
		...Array.from({ length: 6 }, (_, i) => sub(`a${i + 1}`, 'A', hour * (i + 1))),
		...Array.from({ length: 6 }, (_, i) => sub(`b${i + 1}`, 'B', hour * (i + 1) + 1)),
		sub('c', 'C', day)
	];
	const out = rankHome(subs, [], now);
	out.forEach((x, i) => {
		const y = out[i + 1];
		if (!y || x.channelId !== y.channelId) return;
		const rest = new Set(out.slice(i + 1).map((c) => c.channelId));
		rest.delete(x.channelId);
		assert.equal(rest.size, 0, `alternative existed at ${i}`);
	});
});

test('repetition lowers the next video of a channel', () => {
	const out = ids([
		sub('b1', 'B', hour),
		sub('b2', 'B', 2 * hour),
		sub('c1', 'C', 20 * hour),
		sub('d1', 'D', 5 * day)
	]);
	assert.deepEqual(out, ['b1', 'c1', 'b2', 'd1']);
});

test('every third slot is a recommendation while any remain', () => {
	const subs = Array.from({ length: 8 }, (_, i) => sub(`s${i + 1}`, `S${i + 1}`, hour * (i + 1)));
	const recs = Array.from({ length: 4 }, (_, i) => rec(`r${i + 1}`, `R${i + 1}`));
	const out = ids(subs, recs);
	assert.deepEqual(
		out.filter((id) => id.startsWith('r')),
		['r1', 'r2', 'r3', 'r4']
	);
	assert.deepEqual(
		out.map((id, i) => (id.startsWith('r') ? i : -1)).filter((i) => i >= 0),
		[2, 5, 8, 11]
	);
});

test('recommendations alone still fill the list and so do subscriptions', () => {
	assert.deepEqual(ids([], [rec('r1', 'R1'), rec('r2', 'R2')]), ['r1', 'r2']);
	assert.deepEqual(ids([sub('s1', 'S')], []), ['s1']);
});

test('a recommendation of a subscribed video is not listed twice and the subscription copy wins', () => {
	const out = rankHome([sub('x', 'A')], [rec('x', 'A')], now);
	assert.equal(out.length, 1);
	assert.equal(out[0].recommended, false);
});

test('watched, hidden and short videos are dropped', () => {
	const subs = [
		sub('w', 'A'),
		sub('h', 'B'),
		sub('hc', 'H'),
		sub('short', 'C', hour, { isShort: true }),
		sub('ok', 'D')
	];
	const out = ids(
		subs,
		[],
		signals({ watched: ['w'], hiddenVideos: ['h'], hiddenChannels: ['H'] })
	);
	assert.deepEqual(out, ['ok']);
});

test('shorts come back when the viewer asks for them', () => {
	assert.deepEqual(
		ids([sub('short', 'C', hour, { isShort: true })], [], noSignals(), { allowShorts: true }),
		['short']
	);
});

test('a recommendation already in the history is dropped but a started subscription video stays', () => {
	const out = ids([sub('s', 'A')], [rec('r', 'B')], signals({ seen: ['s', 'r'] }));
	assert.deepEqual(out, ['s']);
});

test('only one live or upcoming video is kept', () => {
	const out = ids([
		sub('l1', 'A', hour, { isLive: true }),
		sub('l2', 'B', hour, { isLive: true }),
		sub('v', 'C', day)
	]);
	assert.deepEqual(new Set(out), new Set(['l1', 'v']));
	assert.equal(out.length, 2);
});

test('the live chip lifts the limit', () => {
	const out = ids(
		[sub('l1', 'A', hour, { isLive: true }), sub('l2', 'B', hour, { isLive: true })],
		[],
		noSignals(),
		{ maxLive: Number.MAX_SAFE_INTEGER }
	);
	assert.equal(out.length, 2);
});

test('the same input gives the same order', () => {
	const subs = Array.from({ length: 40 }, (_, i) =>
		sub(`s${i + 1}`, `C${(i + 1) % 7}`, hour * ((i + 1) % 5))
	);
	const recs = Array.from({ length: 12 }, (_, i) => rec(`r${i + 1}`, `R${(i + 1) % 4}`));
	assert.deepEqual(ids(subs, recs), ids([...subs], [...recs]));
});

test('ties keep the input order', () => {
	assert.deepEqual(ids([sub('a', 'A', hour), sub('b', 'B', hour), sub('c', 'C', hour)]), [
		'a',
		'b',
		'c'
	]);
});

test('unknown dates sit between a new and an old video', () => {
	const out = ids(
		[sub('old', 'A', 20 * day), sub('fresh', 'B', hour)],
		[rec('r', 'R')],
		noSignals(),
		{
			recommendEvery: 2
		}
	);
	assert.deepEqual(out, ['fresh', 'r', 'old']);
});

test("a change under the viewer's finger changes only below it", () => {
	const shown = ['a', 'b', 'c', 'd'];
	const ranked = ['r', 'a', 'c', 'b', 'e', 'd'];
	assert.deepEqual(keepingPrefix(shown, 2, ranked), ['a', 'b', 'r', 'c', 'e', 'd']);
	assert.deepEqual(keepingPrefix(shown, 0, ranked), ranked);
	assert.deepEqual(keepingPrefix(['a', 'gone', 'c'], 3, ['c', 'r', 'a']), ['a', 'c', 'r']);
});
