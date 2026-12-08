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
