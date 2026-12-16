import assert from 'node:assert/strict';
import test from 'node:test';

import type { VideoPlay } from '../src/lib/api/model.ts';
import { mergeWatchDetails } from '../src/lib/watchDetails.ts';

const video = (extra: Partial<VideoPlay>): VideoPlay =>
	({
		videoId: 'jNQXAC9IVRw',
		title: '',
		adaptiveFormats: [],
		captions: [],
		formatStreams: [],
		...extra
	}) as VideoPlay;

test('the details bring the title and recommendations and keep what the player holds', () => {
	const current = video({
		dashUrl: 'blob:plain',
		plain: { client: 'VISIONOS' },
		audioLanguage: 'en',
		captions: [{ label: 'English', language_code: 'en', url: 'https://c' }],
		detailsPending: true
	});
	const details = video({
		title: 'Me at the zoo',
		recommendedVideos: [{ videoId: 'a' } as never],
		ytjs: {
			innertube: {} as never,
			video: {} as never,
			clientPlaybackNonce: 'n',
			rawApiResponse: {} as never
		}
	});
	const merged = mergeWatchDetails(current, details);
	assert.equal(merged.title, 'Me at the zoo');
	assert.equal(merged.recommendedVideos.length, 1);
	assert.equal(merged.dashUrl, 'blob:plain');
	assert.deepEqual(merged.plain, { client: 'VISIONOS' });
	assert.equal(merged.audioLanguage, 'en');
	assert.equal(merged.captions.length, 1);
	assert.equal(merged.detailsPending, undefined);
	assert.ok(merged.ytjs);
});

test('a stream the player has not been handed yet does not wipe the details', () => {
	const merged = mergeWatchDetails(
		video({ detailsPending: true }),
		video({ title: 'T', dashUrl: undefined })
	);
	assert.equal(merged.dashUrl, undefined);
	assert.equal(merged.title, 'T');
});
