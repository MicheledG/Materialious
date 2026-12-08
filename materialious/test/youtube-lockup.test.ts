import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	badgesOf,
	listOf,
	overlaysOf,
	recommendationsOf
} from '../src/lib/api/youtubejs/lockup.ts';

// A `LockupView` from YouTube's web `next` response may carry no overlay array
// at all. Reading it unconditionally threw
// `Cannot read properties of undefined (reading 'forEach')`, which failed the
// whole page parse right after the playback's second `/next` request.

interface FakeOverlay {
	is: (type: string) => boolean;
	badges?: FakeOverlay[];
}

function badge(style: string): FakeOverlay & { badge_style: string; text: string } {
	return {
		is: (type) => type === 'ThumbnailBadgeView',
		badge_style: style,
		text: '3:21',
		badges: []
	};
}

function overlay(type: string, badges?: FakeOverlay[]): FakeOverlay {
	return { is: (candidate) => candidate === type, badges };
}

test('a thumbnail view with no overlays yields no overlays', () => {
	assert.deepEqual(overlaysOf({}), []);
	assert.deepEqual(overlaysOf(undefined), []);
});

test('a bottom overlay with no badges yields no badges', () => {
	assert.deepEqual(badgesOf(overlay('ThumbnailBottomOverlayView')), []);
	assert.deepEqual(badgesOf(undefined), []);
});

test('the duration is read from the default badge of a bottom overlay', () => {
	const view = {
		overlays: [
			overlay('ThumbnailBottomOverlayView', [
				badge('THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT'),
				badge('THUMBNAIL_OVERLAY_BADGE_STYLE_SOMETHING_ELSE')
			])
		]
	};

	let length: string | undefined;
	overlaysOf(view).forEach((candidate) => {
		if (candidate.is('ThumbnailBottomOverlayView')) {
			badgesOf(candidate).forEach((candidateBadge) => {
				if (
					candidateBadge.is('ThumbnailBadgeView') &&
					(candidateBadge as { badge_style?: string }).badge_style ===
						'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT'
				) {
					length = (candidateBadge as { text?: string }).text;
				}
			});
		}
	});
	assert.equal(length, '3:21');
});

test('a feed that is not an array yields no recommendations', () => {
	assert.deepEqual(recommendationsOf(undefined), []);
	assert.deepEqual(recommendationsOf(null as unknown as never[]), []);
});

test('a real feed is handed on as it is', () => {
	const cards = [{ id: 'a' }, { id: 'b' }];
	assert.equal(recommendationsOf(cards), cards);
	assert.deepEqual(listOf(['x']), ['x']);
});

import {
	playlistVideoCountOf,
	playlistVideoOf,
	secondsOfClock
} from '../src/lib/api/youtubejs/lockup.ts';

// YouTube serves a playlist's videos as LockupView cards: a list read only as
// the older PlaylistVideo shape showed an empty playlist.

test('a clock reads as seconds', () => {
	assert.equal(secondsOfClock('6:31'), 391);
	assert.equal(secondsOfClock('1:02:03'), 3723);
	assert.equal(secondsOfClock('45'), 45);
	assert.equal(secondsOfClock('Mix'), undefined);
	assert.equal(secondsOfClock(undefined), undefined);
});

test("a playlist's video card yields its video", () => {
	const video = playlistVideoOf(
		{
			content_id: 'abc',
			content_type: 'VIDEO',
			content_image: {
				image: [{ url: 'https://i.ytimg.com/a.jpg', width: 336, height: 188 }],
				overlays: [{ badges: [{ text: '6:31' }] }]
			},
			metadata: {
				title: { text: 'WING IT!' },
				metadata: {
					metadata_rows: [
						{
							metadata_parts: [
								{
									text: {
										text: 'Blender Studio',
										runs: [{ endpoint: { payload: { browseId: 'UC1' } } }]
									}
								}
							]
						}
					]
				}
			}
		},
		2
	);
	assert.deepEqual(video, {
		videoId: 'abc',
		title: 'WING IT!',
		author: 'Blender Studio',
		authorId: 'UC1',
		lengthSeconds: 391,
		index: 2,
		indexId: '2',
		thumbnails: [{ url: 'https://i.ytimg.com/a.jpg', width: 336, height: 188 }]
	});
});

test('a card that is not a video, or has no id, is not a playlist video', () => {
	assert.equal(playlistVideoOf({ content_id: 'x', content_type: 'PLAYLIST' }, 1), undefined);
	assert.equal(playlistVideoOf({ content_type: 'VIDEO' }, 1), undefined);
});

test('a bare video card still yields a video with no duration', () => {
	assert.equal(playlistVideoOf({ content_id: 'x', content_type: 'VIDEO' }, 1)?.lengthSeconds, 0);
});

test("a playlist card's count is read from its badge", () => {
	const card = (text: string) => ({
		content_image: { primary_thumbnail: { overlays: [{ badges: [{ text }] }] } }
	});
	assert.equal(playlistVideoCountOf(card('95 videos')), 95);
	assert.equal(playlistVideoCountOf(card('1,204 videos')), 1204);
	assert.equal(playlistVideoCountOf({}), 0);
});
