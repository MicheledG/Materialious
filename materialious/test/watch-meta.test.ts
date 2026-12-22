// Run with: node --test test/
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { YT } from 'youtubei.js';

import { watchMetaOf, type WatchMetaSource } from '../src/lib/api/youtubejs/watchMeta.ts';

const fixture = (name: string) =>
	JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

// A walled WEB /player has no video details; /next is a trimmed copy of a real answer's shape.
// No request to YouTube is made.
function walledVideo(): YT.VideoInfo {
	const actions = {} as never;
	return new YT.VideoInfo(
		[{ data: fixture('player-walled.json') }, { data: fixture('watch-next-amodei.json') }] as never,
		actions,
		'cpn'
	);
}

test('the walled /player leaves basic_info without author, channel and views', () => {
	const video = walledVideo();
	assert.equal(video.basic_info.author, undefined);
	assert.equal(video.basic_info.channel_id, undefined);
	assert.equal(video.basic_info.view_count, undefined);
});

test('author, channel, views and date come from /next when /player is walled', () => {
	const meta = watchMetaOf(walledVideo());
	assert.equal(meta.author, 'Will Media');
	assert.equal(meta.channelId, 'UCwillmedia0000000000000');
	assert.equal(meta.viewCount, 1234);
	assert.equal(meta.viewCountText, '1,234 views');
	assert.equal(meta.publishedText, 'Dec 12, 2026');
	assert.equal(meta.published, Math.floor(Date.parse('Dec 12, 2026') / 1000));
});

test('the player response wins when it has the details', () => {
	const source = {
		basic_info: { author: 'From player', channel_id: 'UCplayer', view_count: 99 },
		primary_info: { view_count: { original_view_count: 1234 }, published: 'Dec 12, 2026' },
		secondary_info: { owner: { author: { name: 'From next', id: 'UCnext' } } }
	} satisfies WatchMetaSource;
	const meta = watchMetaOf(source);
	assert.equal(meta.author, 'From player');
	assert.equal(meta.channelId, 'UCplayer');
	assert.equal(meta.viewCount, 99);
});

test('nothing anywhere gives empty values, not invented ones', () => {
	const meta = watchMetaOf({ basic_info: {} });
	assert.deepEqual(meta, {
		author: '',
		channelId: '',
		viewCount: 0,
		viewCountText: '0',
		published: 0,
		publishedText: ''
	});
});

test('an original count of 0 beside a real label is not the count', () => {
	const meta = watchMetaOf({
		basic_info: {},
		primary_info: { view_count: { original_view_count: 0, view_count: '1,234,567 views' } }
	});
	assert.equal(meta.viewCount, 1234567);
});
