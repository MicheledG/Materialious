// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
//
// A DASH stream refused past about a minute (YouTube limits the adaptive
// streams Invidious serves: 403 for anything after the first MiB of a range):
// the player switches to the muxed progressive stream, once, and resumes where
// the video was.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	isRefusedStream,
	muxedFallbackApplies,
	muxedResumeTime,
	pickMuxedStream
} from '../src/lib/player/muxedFallback.ts';

const BAD_HTTP_STATUS = 1001;

const itag18 = {
	url: 'https://instance/api/v1/videoplayback?...&itag=18',
	itag: '18',
	type: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
	qualityLabel: '360p'
};

test('a 403 is the refusal the muxed stream answers, however it is reported', () => {
	// Shaka's BAD_HTTP_STATUS carries [uri, status, text, headers, type].
	assert.ok(isRefusedStream({ code: BAD_HTTP_STATUS, data: ['/videoplayback', 403, 'Forbidden'] }));
	// A media element's own error carries the bare status.
	assert.ok(isRefusedStream({ code: 403 }));
});

test('anything else is not: a 401 belongs to the session, not the stream', () => {
	assert.ok(!isRefusedStream({ code: BAD_HTTP_STATUS, data: ['/videoplayback', 401, ''] }));
	assert.ok(!isRefusedStream({ code: 3014 }));
	assert.ok(!isRefusedStream(undefined));
});

test('the muxed stream is itag 18 when the instance lists it', () => {
	const picked = pickMuxedStream(
		[{ ...itag18, itag: '17', qualityLabel: '144p' }, itag18],
		'https://instance/api/manifest/dash/id/x'
	);
	assert.equal(picked?.itag, '18');
});

test('nothing is offered when the stream is already the one playing or absent', () => {
	assert.equal(pickMuxedStream([itag18], itag18.url), null);
	assert.equal(pickMuxedStream([], undefined), null);
	assert.equal(pickMuxedStream(undefined, undefined), null);
	assert.equal(pickMuxedStream([{ ...itag18, url: '' }], undefined), null);
});

test('the fallback applies once, for a recorded video a player shows', () => {
	const input = { stream: itag18, currentUrl: 'dash', liveNow: false, audioOnly: false };
	assert.ok(muxedFallbackApplies({ ...input, alreadyFellBack: false }));
	assert.ok(!muxedFallbackApplies({ ...input, alreadyFellBack: true }));
	assert.ok(!muxedFallbackApplies({ ...input, alreadyFellBack: false, liveNow: true }));
	assert.ok(!muxedFallbackApplies({ ...input, alreadyFellBack: false, audioOnly: true }));
	assert.ok(!muxedFallbackApplies({ ...input, alreadyFellBack: false, stream: null }));
});

test('the muxed stream resumes just before where the video was', () => {
	assert.equal(muxedResumeTime(63.9), 61);
	assert.equal(muxedResumeTime(1), 0);
	assert.equal(muxedResumeTime(0), 0);
	assert.equal(muxedResumeTime(Number.NaN), 0);
});
