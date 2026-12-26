// Run with: node --test test/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { WallCooldown, WalledMemo } from '../src/lib/youtube/botWall.ts';
import { DEFAULT_PLAIN_CLIENTS } from '../src/lib/server/youtube/plainClients.ts';
import {
	plainFormatsOf,
	reportCutOff,
	reportWall,
	resolvePlainPlayer,
	type PlainPlayerDeps,
	type PlayerCallResult
} from '../src/lib/server/youtube/plainPlayer.ts';
import { SABR_PREFER_TTL_MS, SabrPreference } from '../src/lib/server/youtube/sabrPreference.ts';
import { VisitorStore } from '../src/lib/server/youtube/visitorStore.ts';

const VIDEO = 'dQw4w9WgXcQ';

// Shaped like what the plain clients answer (trimmed, no real addresses).
const okAnswer = (videoId = VIDEO, extra: object = {}) => ({
	playabilityStatus: { status: 'OK' },
	videoDetails: { videoId, lengthSeconds: '212' },
	streamingData: {
		expiresInSeconds: '21540',
		formats: [{ itag: 18, url: 'https://rr1.googlevideo.com/videoplayback?itag=18', mimeType: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"', bitrate: 500000 }],
		adaptiveFormats: [
			{
				itag: 137,
				url: 'https://rr1.googlevideo.com/videoplayback?itag=137',
				mimeType: 'video/mp4; codecs="avc1.640028"',
				bitrate: 4000000,
				width: 1920,
				height: 1080,
				fps: 30,
				initRange: { start: '0', end: '739' },
				indexRange: { start: '740', end: '1500' }
			},
			{
				itag: 140,
				url: 'https://rr1.googlevideo.com/videoplayback?itag=140',
				mimeType: 'audio/mp4; codecs="mp4a.40.2"',
				bitrate: 130000,
				initRange: { start: '0', end: '722' },
				indexRange: { start: '723', end: '1200' }
			},
			{
				itag: 140,
				url: 'https://rr1.googlevideo.com/videoplayback?itag=140&drc=1',
				mimeType: 'audio/mp4; codecs="mp4a.40.2"',
				bitrate: 130000,
				isDrc: true,
				initRange: { start: '0', end: '722' },
				indexRange: { start: '723', end: '1200' }
			}
		]
	},
	...extra
});
const botWall = () => ({
	playabilityStatus: { status: 'LOGIN_REQUIRED', reason: "Sign in to confirm you're not a bot" }
});
const privateVideo = () => ({ playabilityStatus: { status: 'ERROR', reason: 'Video unavailable' } });

type Script = (client: string, call: number, videoId: string) => PlayerCallResult | Error;

function setup(script: Script, options: { enabled?: boolean } = {}) {
	let now = 1_000_000_000;
	const calls: { client: string; visitorData?: string }[] = [];
	const counts = new Map<string, number>();
	let visitors = 0;
	const deps: PlainPlayerDeps = {
		enabled: () => options.enabled ?? true,
		clients: () => DEFAULT_PLAIN_CLIENTS,
		visitor: new VisitorStore({
			storage: { read: () => undefined, write: () => {} },
			now: () => now,
			fetchVisitor: async () => `visitor-${++visitors}`
		}),
		cooldown: new WallCooldown(() => now),
		walled: new WalledMemo(() => now),
		sabrPrefer: new SabrPreference(() => now),
		callPlayer: async (client, videoId, visitorData) => {
			calls.push({ client: client.name, visitorData });
			const n = (counts.get(client.name) ?? 0) + 1;
			counts.set(client.name, n);
			const answer = script(client.name, n, videoId);
			if (answer instanceof Error) throw answer;
			return answer;
		}
	};
	return { deps, calls, advance: (ms: number) => (now += ms) };
}

const json = (body: unknown, status = 200): PlayerCallResult => ({ status, json: body });

test('the first client that answers with formats wins and the rest are not asked', async () => {
	const t = setup(() => json(okAnswer()));
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(result.source, 'plain');
	assert.equal(result.source === 'plain' && result.client, 'VISIONOS');
	assert.deepEqual(t.calls.map((c) => c.client), ['VISIONOS']);
	assert.equal(result.source === 'plain' && result.expiresInSeconds, 21540);
	assert.equal(result.source === 'plain' && result.lengthSeconds, 212);
});

test('the answer carries the video\'s own title, channel and thumbnails for the page to show at once', async () => {
	const t = setup(() =>
		json({
			...okAnswer(),
			videoDetails: {
				videoId: VIDEO,
				lengthSeconds: '212',
				title: 'A title',
				author: 'A channel',
				channelId: 'UC123',
				viewCount: '42',
				thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/a.jpg', width: 120, height: 90 }, { url: 'x' }] }
			}
		})
	);
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.deepEqual(result.source === 'plain' && result.details, {
		title: 'A title',
		author: 'A channel',
		channelId: 'UC123',
		viewCount: 42,
		thumbnails: [{ url: 'https://i.ytimg.com/a.jpg', width: 120, height: 90 }]
	});
});

test('the request carries the persisted visitor identity', async () => {
	const t = setup(() => json(okAnswer()));
	await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(t.calls[0].visitorData, 'visitor-1');
});

test('a client that fails to answer hands over to the next one', async () => {
	const t = setup((client) => (client === 'VISIONOS' ? new Error('socket hang up') : json(okAnswer())));
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(result.source === 'plain' && result.client, 'IOS_PRODUCER');
	assert.deepEqual(t.calls.map((c) => c.client), ['VISIONOS', 'IOS_PRODUCER']);
});

test('an HTTP error or a refusal of the video hands over to the next client', async () => {
	const t = setup((client) => (client === 'VISIONOS' ? json({}, 500) : json(okAnswer())));
	assert.equal((await resolvePlainPlayer(t.deps, VIDEO)).source, 'plain');
	const u = setup((client) => (client === 'VISIONOS' ? json(privateVideo()) : json(okAnswer())));
	const r = await resolvePlainPlayer(u.deps, VIDEO);
	assert.equal(r.source === 'plain' && r.client, 'IOS_PRODUCER');
});

test('an answer for another video is skipped', async () => {
	const t = setup((client) =>
		client === 'VISIONOS' ? json(okAnswer('aaaaaaaaaaa')) : json(okAnswer())
	);
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(result.source === 'plain' && result.client, 'IOS_PRODUCER');
});

test('a walled first client still lets the second one answer, with no pause', async () => {
	const t = setup((client) => (client === 'VISIONOS' ? json(botWall()) : json(okAnswer())));
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(result.source, 'plain');
	assert.equal(t.deps.cooldown.active(), false);
});

test('every client walled: one new identity, one more pass, then SABR and a pause', async () => {
	const t = setup(() => json(botWall()));
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.deepEqual(result, { source: 'sabr', reason: 'walled', detail: 'paused 60s' });
	assert.deepEqual(t.calls.map((c) => [c.client, c.visitorData]), [
		['VISIONOS', 'visitor-1'],
		['IOS_PRODUCER', 'visitor-1'],
		['VISIONOS', 'visitor-2'],
		['IOS_PRODUCER', 'visitor-2']
	]);
	assert.equal(t.deps.cooldown.active(), true);
});

test('the second pass can succeed with the new identity, and clears the pause', async () => {
	const t = setup((_client, call) => (call <= 1 ? json(botWall()) : json(okAnswer())));
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(result.source, 'plain');
	assert.equal(t.deps.cooldown.active(), false);
});

test('a Google /sorry/ redirect counts as a wall', async () => {
	const t = setup(() => ({ status: 200, url: 'https://www.google.com/sorry/index?continue=x', json: {} }));
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(result.source === 'sabr' && result.reason, 'walled');
});

test('during the pause YouTube is not asked at all, for any video', async () => {
	const t = setup(() => json(botWall()));
	await resolvePlainPlayer(t.deps, VIDEO);
	const before = t.calls.length;
	const other = await resolvePlainPlayer(t.deps, 'bbbbbbbbbbb');
	assert.equal(other.source === 'sabr' && other.reason, 'cooldown');
	assert.equal(t.calls.length, before);
});

test('the pause backs off: 60 s, then 120 s on the next wall', async () => {
	const t = setup(() => json(botWall()));
	await resolvePlainPlayer(t.deps, VIDEO);
	t.advance(61_000);
	const second = await resolvePlainPlayer(t.deps, 'bbbbbbbbbbb');
	assert.equal(second.source === 'sabr' && second.detail, 'paused 120s');
});

test('a video just refused is answered from memory for 90 seconds', async () => {
	const t = setup(() => json(botWall()));
	await resolvePlainPlayer(t.deps, VIDEO);
	t.deps.cooldown.clear();
	const before = t.calls.length;
	const again = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(again.source === 'sabr' && again.reason, 'walled');
	assert.equal(t.calls.length, before);
	t.advance(91_000);
	await resolvePlainPlayer(t.deps, VIDEO);
	assert.ok(t.calls.length > before);
});

test('an unavailable video is SABR with no pause', async () => {
	const t = setup(() => json(privateVideo()));
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(result.source === 'sabr' && result.reason, 'unplayable');
	assert.equal(t.deps.cooldown.active(), false);
});

test('a live answers with its playlist, the first client that has it', async () => {
	const t = setup(() =>
		json({
			playabilityStatus: { status: 'OK' },
			videoDetails: { videoId: VIDEO, isLive: true, title: 'On air', channelId: 'UCx' },
			streamingData: { hlsManifestUrl: 'https://manifest.googlevideo.com/api/manifest/hls_variant/x' }
		})
	);
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(t.calls.length, 1);
	assert.equal(result.source, 'sabr');
	assert.ok(result.source === 'sabr');
	assert.equal(result.reason, 'live');
	assert.equal(result.live?.hlsUrl, 'https://manifest.googlevideo.com/api/manifest/hls_variant/x');
	assert.equal(result.details?.title, 'On air');
});

test('a scheduled video says so, with its start', async () => {
	const t = setup(() =>
		json({
			playabilityStatus: {
				status: 'LIVE_STREAM_OFFLINE',
				reason: 'This live event will begin in 2 days.',
				liveStreamability: {
					liveStreamabilityRenderer: {
						offlineSlate: {
							liveStreamOfflineSlateRenderer: { scheduledStartTime: '1798455600' }
						}
					}
				}
			},
			videoDetails: { videoId: VIDEO, isUpcoming: true, title: 'Later' }
		})
	);
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(t.calls.length, 1);
	assert.ok(result.source === 'sabr');
	assert.equal(result.reason, 'upcoming');
	assert.equal(result.startsAt, 1798455600);
	assert.equal(result.detail, 'This live event will begin in 2 days.');
	assert.equal(result.live, undefined);
	assert.equal(t.deps.cooldown.active(), false);
});

test('a live without a playlist or an answer with no usable formats is SABR', async () => {
	const live = setup(() => json(okAnswer(VIDEO, { videoDetails: { videoId: VIDEO, isLive: true } })));
	assert.equal((await resolvePlainPlayer(live.deps, VIDEO)).source, 'sabr');
	const bare = setup(() => json({ playabilityStatus: { status: 'OK' }, streamingData: {} }));
	const result = await resolvePlainPlayer(bare.deps, VIDEO);
	assert.equal(result.source === 'sabr' && result.reason, 'no-plain-formats');
});

test('the kill switch sends everything to SABR without asking YouTube', async () => {
	const t = setup(() => json(okAnswer()), { enabled: false });
	assert.deepEqual(await resolvePlainPlayer(t.deps, VIDEO), { source: 'sabr', reason: 'disabled' });
	assert.equal(t.calls.length, 0);
});

test('a cut-off stream sends that video to SABR for six hours', async () => {
	const t = setup((_client, _call, id) => json(okAnswer(id)));
	reportCutOff(t.deps, VIDEO);
	assert.equal((await resolvePlainPlayer(t.deps, VIDEO)).source === 'sabr', true);
	assert.equal(t.calls.length, 0);
	assert.equal((await resolvePlainPlayer(t.deps, 'bbbbbbbbbbb')).source, 'plain');
	t.advance(SABR_PREFER_TTL_MS - 1);
	assert.equal((await resolvePlainPlayer(t.deps, VIDEO)).source === 'sabr', true);
	t.advance(2);
	assert.equal((await resolvePlainPlayer(t.deps, VIDEO)).source, 'plain');
});

test('a wall the page reports on its WEB client does not pause the plain lookups', async () => {
	const t = setup(() => json(okAnswer()));
	reportWall(t.deps, VIDEO);
	assert.equal(t.deps.cooldown.active(), false);
	assert.equal(t.deps.walled.has(VIDEO), false);
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(result.source, 'plain');
});

test('a wall every plain client meets still pauses the lookups', async () => {
	const t = setup(() => json(botWall()));
	await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(t.deps.cooldown.active(), true);
	const again = await resolvePlainPlayer(t.deps, 'bbbbbbbbbbb');
	assert.equal(again.source === 'sabr' && again.reason, 'cooldown');
});

test('a network failure of everything is SABR, never an exception', async () => {
	const t = setup(() => new Error('offline'));
	const result = await resolvePlainPlayer(t.deps, VIDEO);
	assert.equal(result.source, 'sabr');
	assert.equal(t.deps.cooldown.active(), false);
});

test('formats: loudness-compressed audio and ranges-less adaptive formats are left out', () => {
	const formats = plainFormatsOf(okAnswer());
	assert.deepEqual(
		formats.map((f) => [f.itag, f.muxed]),
		[
			[137, false],
			[140, false],
			[18, true]
		]
	);
	assert.deepEqual(formats[0].initRange, { start: 0, end: 739 });
	const noRanges = okAnswer();
	delete (noRanges.streamingData.adaptiveFormats[0] as { initRange?: unknown }).initRange;
	assert.equal(plainFormatsOf(noRanges).some((f) => f.itag === 137), false);
});
