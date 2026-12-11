import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isShortItem } from '../src/lib/filtering/shorts.js';
import { filterFeed } from '../src/lib/newui/feedFilter.js';

const video = (over: Record<string, unknown>) => ({
	type: 'shortVideo',
	title: 'A video',
	lengthSeconds: 600,
	...over
});

test('an item without a length is a Short (shorts tab, search)', () => {
	assert.ok(isShortItem(video({ lengthSeconds: 0 })));
	assert.ok(isShortItem(video({ type: 'video', lengthSeconds: 0 })));
});

test('a playlist or channel is never a Short', () => {
	assert.ok(!isShortItem({ type: 'playlist', title: 'x' }));
	assert.ok(!isShortItem({ type: 'channel' }));
});

test('feed items are all tagged shortVideo: the length decides', () => {
	assert.ok(isShortItem(video({ lengthSeconds: 30 })));
	assert.ok(isShortItem(video({ lengthSeconds: 60 })));
	assert.ok(!isShortItem(video({ lengthSeconds: 61 })));
	assert.ok(!isShortItem(video({ lengthSeconds: 417 })));
});

test('a normal short video is kept', () => {
	assert.ok(!isShortItem(video({ type: 'video', lengthSeconds: 45 })));
	assert.ok(!isShortItem(video({ lengthSeconds: 150 })));
});

test('#shorts in the title marks up to three minutes', () => {
	assert.ok(isShortItem(video({ lengthSeconds: 120, title: 'Cat jumps #Shorts' })));
	assert.ok(isShortItem(video({ type: 'video', lengthSeconds: 90, title: '#short cat' })));
	assert.ok(isShortItem(video({ lengthSeconds: 180, title: 'cat (#shorts)' })));
	assert.ok(!isShortItem(video({ lengthSeconds: 181, title: 'cat #shorts' })));
	assert.ok(!isShortItem(video({ lengthSeconds: 120, title: 'cat #shortsqueeze' })));
	assert.ok(!isShortItem(video({ lengthSeconds: 1200, title: 'Full film #shorts' })));
});

test('live, upcoming and premieres are not Shorts', () => {
	assert.ok(!isShortItem(video({ lengthSeconds: 0, liveNow: true })));
	assert.ok(!isShortItem(video({ lengthSeconds: 0, isUpcoming: true })));
	assert.ok(!isShortItem(video({ lengthSeconds: 0, type: 'stream' })));
	assert.ok(!isShortItem(video({ lengthSeconds: 0, premiereTimestamp: 1_800_000_000 })));
});

test('the Videos chip drops Shorts by the same rule', () => {
	const items = [
		video({ lengthSeconds: 30, title: 's' }),
		video({ lengthSeconds: 900, title: 'long' })
	];
	assert.deepEqual(
		filterFeed(items, 'videos', 0).map((i) => i.title),
		['long']
	);
});
