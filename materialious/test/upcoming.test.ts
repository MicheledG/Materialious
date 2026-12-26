import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isUpcomingAnswer, readyToPlay, startedVideos, startsAtMs } from '../src/lib/upcoming.ts';

test('only a schedule is upcoming, not every unplayable video', () => {
	assert.equal(isUpcomingAnswer(true, 'OK'), true);
	assert.equal(isUpcomingAnswer(undefined, 'LIVE_STREAM_OFFLINE'), true);
	for (const status of ['OK', 'LOGIN_REQUIRED', 'UNPLAYABLE', 'ERROR', undefined])
		assert.equal(isUpcomingAnswer(false, status), false);
});

test('a start is read in milliseconds from either backend', () => {
	assert.equal(startsAtMs({ premiereTimestamp: 1_800_000_000 }), 1_800_000_000_000);
	assert.equal(startsAtMs({ premiereTimestamp: 1_800_000_000_000 }), 1_800_000_000_000);
	assert.equal(startsAtMs({ premiereTimestamp: 0 }), 0);
	assert.equal(startsAtMs({}), 0);
});

test('the player starts only once it has streams', () => {
	assert.equal(readyToPlay({ isUpcoming: true, dashUrl: 'a' }), false);
	assert.equal(readyToPlay({ isUpcoming: false }), false);
	assert.equal(readyToPlay({ hlsUrl: 'a' }), true);
});

test('autoplay passes over what has not started', () => {
	const videos = [{ id: 'a', isUpcoming: true }, { id: 'b' }, { id: 'c', isUpcoming: false }];
	assert.deepEqual(
		startedVideos(videos).map((video) => video.id),
		['b', 'c']
	);
});
