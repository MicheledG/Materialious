// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resumeNoticeTime } from '../src/lib/player/resume.ts';
import { shortsOf, startIndex, withoutShelved } from '../src/lib/shorts/shelf.ts';
import { findWatchLater, watchLaterProvider } from '../src/lib/watchLaterList.ts';

const clip = (videoId: string, extra: object = {}) => ({
	videoId,
	type: 'shortVideo',
	title: videoId,
	lengthSeconds: 30,
	...extra
});
const video = (videoId: string) => ({ videoId, type: 'video', title: videoId, lengthSeconds: 600 });

test('the shelf takes the Shorts of the feed, in order, each once', () => {
	const feed = [video('a'), clip('s1'), video('b'), clip('s2'), clip('s1'), clip('s3')];
	assert.deepEqual(
		shortsOf(feed).map((item) => item.videoId),
		['s1', 's2', 's3']
	);
});

test('live streams and long videos are not Shorts, a #shorts title up to three minutes is', () => {
	const feed = [
		clip('live', { liveNow: true }),
		clip('long', { lengthSeconds: 300 }),
		{ ...video('tagged'), title: 'Pan flip #shorts', lengthSeconds: 90 }
	];
	assert.deepEqual(
		shortsOf(feed).map((item) => item.videoId),
		['tagged']
	);
});

test('the shelf is capped', () => {
	const feed = Array.from({ length: 50 }, (_, i) => clip(`s${i}`));
	assert.equal(shortsOf(feed).length, 30);
	assert.equal(shortsOf(feed, 5).length, 5);
});

test('a clip in the shelf is left out of the grid, the rest keeps its order', () => {
	const feed = [video('a'), clip('s1'), video('b')];
	const shelf = shortsOf(feed);
	assert.deepEqual(
		withoutShelved(feed, shelf).map((item) => item.videoId),
		['a', 'b']
	);
	assert.equal(withoutShelved(feed, []).length, 3);
});

test('the pager starts on the clip asked for, else the first', () => {
	assert.equal(startIndex(['a', 'b', 'c'], 'c'), 2);
	assert.equal(startIndex(['a', 'b', 'c'], 'zz'), 0);
	assert.equal(startIndex(['a', 'b', 'c'], null), 0);
});

test('Watch later is found by YouTube id or by its title, in English or Italian', () => {
	const lists = [
		{ playlistId: 'PL1', title: 'Cooking' },
		{ playlistId: 'PL2', title: 'Guarda più tardi' }
	];
	assert.equal(findWatchLater(lists)?.playlistId, 'PL2');
	assert.equal(findWatchLater([{ playlistId: 'WL', title: 'x' }])?.playlistId, 'WL');
	assert.equal(findWatchLater([{ playlistId: 'PL3', title: ' Watch later ' }])?.playlistId, 'PL3');
	assert.equal(findWatchLater(lists.slice(0, 1)), undefined);
});

test('a new Watch later list goes to the Materialious account first, else to Invidious, else nowhere', () => {
	assert.equal(watchLaterProvider(true, true), 'materialious');
	assert.equal(watchLaterProvider(false, true), 'invidious');
	assert.equal(watchLaterProvider(false, false), undefined);
});

test('the resume toast is for a start from the history of at least five seconds', () => {
	assert.equal(resumeNoticeTime(130.7, true), 130);
	assert.equal(resumeNoticeTime(4, true), undefined);
	assert.equal(resumeNoticeTime(130, false), undefined);
	assert.equal(resumeNoticeTime(Number.NaN, true), undefined);
});
