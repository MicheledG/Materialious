import assert from 'node:assert/strict';
import test from 'node:test';
import {
	ShortsCache,
	isChannelId,
	parseChannelShorts,
	shortsBrowseBody
} from '../src/lib/server/youtube/shorts.ts';

const lockup = (id: string, title: string, views: string) => ({
	richItemRenderer: {
		content: {
			shortsLockupViewModel: {
				onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: id } } },
				overlayMetadata: {
					primaryText: { content: title },
					secondRow: { metadataParts: [{ text: { content: views } }] }
				},
				thumbnailViewModel: {
					thumbnailViewModel: {
						image: {
							sources: [{ url: `https://i.ytimg.com/vi/${id}/hq720.jpg`, width: 405, height: 720 }]
						}
					}
				}
			}
		}
	}
});
const more = {
	continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'TOK' } } }
};
const page = (items: unknown[]) => ({
	metadata: { channelMetadataRenderer: { title: 'Chan' } },
	contents: {
		twoColumnBrowseResultsRenderer: {
			tabs: [
				{ tabRenderer: { title: 'Videos' } },
				{ tabRenderer: { selected: true, content: { richGridRenderer: { contents: items } } } }
			]
		}
	}
});
const ID = 'UCB_qr75-ydFVKSF9Dmo6izg';

test('the first page yields shorts in the shape the clients read, and the next token', () => {
	const out = parseChannelShorts(page([lockup('aaaaaaaaaa1', 'One', '3K views'), more]), ID);
	assert.equal(out.continuation, 'TOK');
	assert.equal(out.videos.length, 1);
	assert.equal(out.videos[0].type, 'shortVideo');
	assert.equal(out.videos[0].videoId, 'aaaaaaaaaa1');
	assert.equal(out.videos[0].title, 'One');
	assert.equal(out.videos[0].author, 'Chan');
	assert.equal(out.videos[0].authorId, ID);
	assert.equal(out.videos[0].viewCountText, '3K views');
	assert.equal(out.videos[0].videoThumbnails[0].height, 720);
});

test('a continuation answer is read from its append action', () => {
	const out = parseChannelShorts(
		{
			onResponseReceivedActions: [
				{
					appendContinuationItemsAction: {
						continuationItems: [lockup('bbbbbbbbbb2', 'Two', '1 view')]
					}
				}
			]
		},
		ID
	);
	assert.deepEqual(
		out.videos.map((v) => v.videoId),
		['bbbbbbbbbb2']
	);
	assert.equal(out.continuation, undefined);
});

test('entries without a video id and unknown shapes are skipped', () => {
	const other = page([{ richItemRenderer: { content: { videoRenderer: {} } } }]);
	assert.deepEqual(parseChannelShorts(other, ID).videos, []);
	assert.deepEqual(parseChannelShorts(null, ID).videos, []);
});

test('the browse body asks for the tab, or continues it', () => {
	assert.equal(shortsBrowseBody(ID).browseId, ID);
	assert.equal(shortsBrowseBody(ID).params, 'EgZzaG9ydHPyBgUKA5oBAA==');
	assert.deepEqual(shortsBrowseBody(ID, 'T'), { continuation: 'T' });
	assert.equal(isChannelId(ID), true);
	assert.equal(isChannelId('../x'), false);
});

test('answers are remembered for the time to live, and an empty one is not', async () => {
	let calls = 0;
	let clock = 0;
	const real = parseChannelShorts(page([lockup('cccccccccc3', 'T', '')]), ID);
	const cache = new ShortsCache(
		async () => (++calls === 1 ? { videos: [] } : real),
		1000,
		10,
		() => clock
	);
	await cache.get(ID);
	await cache.get(ID);
	assert.equal(calls, 2, 'the empty answer was asked for again');
	await cache.get(ID);
	assert.equal(calls, 2, 'the real one is remembered');
	clock = 1001;
	await cache.get(ID);
	assert.equal(calls, 3, 'and asked for again after its time');
});
