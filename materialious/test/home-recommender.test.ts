import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	createHomeRecommender,
	interleave,
	type HistoryLine,
	type RecommendedVideo
} from '../src/lib/home/homeRecommender.js';
import { addHiddenVideo, MAX_HIDDEN_VIDEOS } from '../src/lib/home/homeHidden.js';
import { homeOrder } from '../src/lib/home/homeItems.js';
import { noSignals } from '../src/lib/home/homeRanker.js';

const v = (
	id: string,
	author = `A-${id}`,
	extra: Partial<RecommendedVideo> = {}
): RecommendedVideo => ({
	videoId: id,
	authorId: author,
	...extra
});
const line = (id: string, watched: number, length = 100, progress = 0): HistoryLine => ({
	videoId: id,
	watched,
	lengthSeconds: length,
	progress
});

function make(over: Partial<Parameters<typeof createHomeRecommender>[0]> = {}) {
	const calls: string[] = [];
	let time = 0;
	const recommender = createHomeRecommender({
		history: async () => [
			line('h1', 5),
			line('h2', 4),
			line('h3', 3),
			line('h4', 2),
			line('h5', 1),
			line('h6', 0)
		],
		related: async (id) => {
			calls.push(`related:${id}`);
			return [v(`${id}-a`), v(`${id}-b`)];
		},
		popular: async () => {
			calls.push('popular');
			return [v('pop')];
		},
		trending: async () => {
			calls.push('trending');
			return [v('trend')];
		},
		clock: () => time,
		...over
	});
	return { recommender, calls, advance: (ms: number) => (time += ms) };
}

test('the five newest videos of the history seed the recommendations, interleaved', async () => {
	const { recommender, calls } = make();
	const { recommendations } = await recommender.load();
	assert.deepEqual(calls.sort(), [
		'related:h1',
		'related:h2',
		'related:h3',
		'related:h4',
		'related:h5'
	]);
	assert.deepEqual(
		recommendations.slice(0, 5).map((c) => c.videoId),
		['h1-a', 'h2-a', 'h3-a', 'h4-a', 'h5-a']
	);
	assert.ok(recommendations.every((c) => c.recommended));
});

test('without history the popular list stands in, then trending', async () => {
	const none = make({ history: async () => [] });
	assert.deepEqual(
		(await none.recommender.load()).recommendations.map((c) => c.videoId),
		['pop']
	);
	const both = make({
		history: async () => [],
		popular: async () => {
			throw new Error('down');
		}
	});
	assert.deepEqual(
		(await both.recommender.load()).recommendations.map((c) => c.videoId),
		['trend']
	);
});

test('a failing source is an empty list, not an error', async () => {
	const { recommender } = make({
		history: async () => [line('h1', 1)],
		related: async () => {
			throw new Error('boom');
		},
		popular: async () => {
			throw new Error('boom');
		},
		trending: async () => {
			throw new Error('boom');
		}
	});
	assert.deepEqual((await recommender.load()).recommendations, []);
});

test('the answer is cached for 30 minutes and a forced load asks again', async () => {
	const { recommender, calls, advance } = make();
	await recommender.load();
	const first = calls.length;
	await recommender.load();
	assert.equal(calls.length, first);
	advance(29 * 60 * 1000);
	await recommender.load();
	assert.equal(calls.length, first);
	advance(2 * 60 * 1000);
	await recommender.load();
	assert.equal(calls.length, first * 2);
	await recommender.load(true);
	assert.equal(calls.length, first * 3);
});

test('watched is 90 percent or more; seen is anything in the history', async () => {
	const { recommender } = make({
		history: async () => [line('done', 2, 100, 95), line('half', 1, 100, 50)]
	});
	const { watched, seen } = await recommender.load();
	assert.deepEqual([...watched], ['done']);
	assert.deepEqual([...seen].sort(), ['done', 'half']);
});

test('interleave takes one from each list in turn and drops repeats', () => {
	assert.deepEqual(
		interleave([
			[v('a'), v('b')],
			[v('a'), v('c'), v('d')]
		]).map((x) => x.videoId),
		['a', 'b', 'c', 'd']
	);
});

test('a video of a minute or less is taken for a Short', async () => {
	const { recommender } = make({
		history: async () => [],
		popular: async () => [v('s', 'X', { lengthSeconds: 45 }), v('l', 'X', { lengthSeconds: 600 })]
	});
	const [short, long] = (await recommender.load()).recommendations;
	assert.equal(short.isShort, true);
	assert.equal(long.isShort, false);
});

test('hidden videos are capped at 500, newest kept', () => {
	let list: string[] = [];
	for (let i = 0; i < MAX_HIDDEN_VIDEOS + 5; i++) list = addHiddenVideo(list, `v${i}`);
	assert.equal(list.length, MAX_HIDDEN_VIDEOS);
	assert.equal(list[0], 'v5');
	assert.deepEqual(addHiddenVideo(['a', 'b'], 'a'), ['b', 'a']);
});

test('homeOrder maps feed items, drops Shorts and honours the chips', () => {
	const now = 10_000_000;
	const feed = [
		{ videoId: 'new', authorId: 'A', published: now - 3600, lengthSeconds: 600, type: 'video' },
		{
			videoId: 'old',
			authorId: 'B',
			published: now - 9 * 86400,
			lengthSeconds: 600,
			type: 'video'
		},
		{ videoId: 'sh', authorId: 'C', published: now - 3600, lengthSeconds: 30, type: 'shortVideo' },
		{
			videoId: 'live',
			authorId: 'D',
			published: now,
			lengthSeconds: 0,
			liveNow: true,
			type: 'video'
		}
	];
	assert.deepEqual(homeOrder(feed, [], noSignals(), 'all', now).sort(), ['live', 'new', 'old']);
	assert.deepEqual(homeOrder(feed, [], noSignals(), 'live', now), ['live']);
	assert.deepEqual(homeOrder(feed, [], noSignals(), 'today', now).sort(), ['live', 'new']);
});
