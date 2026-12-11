// Run with: node --test test/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	audioLanguage,
	buildPlainManifest,
	splitMimeType,
	type PlainStreamFormat
} from '../src/lib/player/plain/dash.ts';
import { CUT_OFF_AFTER_SECONDS, plainRefusalAction } from '../src/lib/player/plain/recovery.ts';

const video: PlainStreamFormat = {
	itag: 137,
	url: 'https://rr1.googlevideo.com/videoplayback?a=1&b=2',
	mimeType: 'video/mp4; codecs="avc1.640028"',
	bitrate: 4_000_000,
	width: 1920,
	height: 1080,
	fps: 30,
	initRange: { start: 0, end: 739 },
	indexRange: { start: 740, end: 1500 },
	muxed: false
};
const audio: PlainStreamFormat = {
	itag: 140,
	url: 'https://rr1.googlevideo.com/videoplayback?itag=140',
	mimeType: 'audio/mp4; codecs="mp4a.40.2"',
	bitrate: 130_000,
	audioSampleRate: 44100,
	audioChannels: 2,
	initRange: { start: 0, end: 722 },
	indexRange: { start: 723, end: 1200 },
	muxed: false
};
const toUrl = (url: string) => `https://host/api/proxy/${encodeURIComponent(url)}`;

test('mime types split into container and codecs', () => {
	assert.deepEqual(splitMimeType('video/mp4; codecs="avc1.640028"'), {
		container: 'video/mp4',
		codecs: 'avc1.640028'
	});
	assert.deepEqual(splitMimeType('audio/webm; codecs="opus"').container, 'audio/webm');
});

test('a manifest describes each format as one file with its byte ranges, through the proxy', () => {
	const mpd = buildPlainManifest({ formats: [video, audio], durationSeconds: 212, toUrl })!;
	assert.match(mpd, /mediaPresentationDuration="PT212.000S"/);
	assert.match(mpd, /<Representation id="137" codecs="avc1.640028" bandwidth="4000000" width="1920" height="1080" frameRate="30">/);
	assert.match(mpd, /<SegmentBase indexRange="740-1500"><Initialization range="0-739"\/>/);
	assert.match(mpd, new RegExp(`<BaseURL>${toUrl(video.url).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '&amp;')}</BaseURL>`));
	assert.match(mpd, /contentType="audio"/);
	assert.match(mpd, /audioSamplingRate="44100"/);
});

test('every address is the proxied one, never the raw googlevideo one', () => {
	const mpd = buildPlainManifest({ formats: [video, audio], durationSeconds: 60, toUrl })!;
	const bases = [...mpd.matchAll(/<BaseURL>([^<]*)<\/BaseURL>/g)].map((m) => m[1]);
	assert.equal(bases.length, 2);
	for (const base of bases) assert.ok(base.startsWith('https://host/api/proxy/'), base);
	assert.ok(!mpd.includes('<BaseURL>https://rr1'));
});

test('ampersands in an address are escaped so the manifest stays well formed', () => {
	const mpd = buildPlainManifest({
		formats: [video, audio],
		durationSeconds: 60,
		toUrl: (url) => url
	})!;
	assert.ok(mpd.includes('videoplayback?a=1&amp;b=2'));
	assert.ok(!/&(?!amp;|lt;|gt;|quot;)/.test(mpd));
});

test('audio tracks of different languages are separate sets, the default one marked main', () => {
	const en = { ...audio, itag: 140, audioTrack: { id: 'en.4', displayName: 'English', isDefault: true } };
	const it = { ...audio, itag: 141, audioTrack: { id: 'it.4', displayName: 'Italian', isDefault: false } };
	const mpd = buildPlainManifest({ formats: [video, en, it], durationSeconds: 60, toUrl })!;
	assert.equal(mpd.match(/contentType="audio"/g)?.length, 2);
	assert.match(mpd, /lang="en" label="English"[^>]*><Role schemeIdUri="urn:mpeg:dash:role:2011" value="main"/);
	assert.match(mpd, /lang="it" label="Italian"[^>]*><Role schemeIdUri="urn:mpeg:dash:role:2011" value="alternate"/);
});

test('video of two containers makes two sets', () => {
	const webm = { ...video, itag: 248, mimeType: 'video/webm; codecs="vp9"' };
	const mpd = buildPlainManifest({ formats: [video, webm, audio], durationSeconds: 60, toUrl })!;
	assert.equal(mpd.match(/contentType="video"/g)?.length, 2);
});

test('no manifest without video, audio, ranges or a length', () => {
	assert.equal(buildPlainManifest({ formats: [video], durationSeconds: 60, toUrl }), null);
	assert.equal(buildPlainManifest({ formats: [audio], durationSeconds: 60, toUrl }), null);
	assert.equal(
		buildPlainManifest({ formats: [{ ...video, indexRange: undefined }, audio], durationSeconds: 60, toUrl }),
		null
	);
	assert.equal(buildPlainManifest({ formats: [video, audio], toUrl }), null);
	assert.equal(
		buildPlainManifest({ formats: [{ ...video, muxed: true }, audio], durationSeconds: 60, toUrl }),
		null
	);
});

test('the length falls back to the longest format when the answer has none', () => {
	const mpd = buildPlainManifest({
		formats: [{ ...video, approxDurationMs: 90_500 }, audio],
		toUrl
	})!;
	assert.match(mpd, /PT90.500S/);
});

test('languages come from the track id', () => {
	assert.equal(audioLanguage('en.4'), 'en');
	assert.equal(audioLanguage('pt-BR.10'), 'pt-BR');
	assert.equal(audioLanguage(undefined), 'und');
	assert.equal(audioLanguage('???'), 'und');
});

test('a refusal after playback began is a cut-off: SABR at once', () => {
	assert.equal(plainRefusalAction({ playbackSeconds: CUT_OFF_AFTER_SECONDS + 1, refusalsSoFar: 0 }), 'sabr');
	assert.equal(plainRefusalAction({ playbackSeconds: 62, refusalsSoFar: 0 }), 'sabr');
});

test('a refusal at the start gets one fresh response, then SABR', () => {
	assert.equal(plainRefusalAction({ playbackSeconds: 0, refusalsSoFar: 0 }), 'reload');
	assert.equal(plainRefusalAction({ playbackSeconds: 0, refusalsSoFar: 1 }), 'sabr');
});
