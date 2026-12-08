// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	fetchPlayerResponseWithRetry,
	isUsablePlayerResponse,
	type RawPlayerData
} from '../src/lib/player/sabr/playerResponseRetry.ts';

const good: RawPlayerData = {
	playabilityStatus: { status: 'OK' },
	streamingData: { adaptiveFormats: [{ itag: 18 }], serverAbrStreamingUrl: 'https://example/sabr' }
};
const noFormats: RawPlayerData = {
	playabilityStatus: { status: 'OK' },
	streamingData: { serverAbrStreamingUrl: 'https://example/sabr' }
};
const notOk: RawPlayerData = { playabilityStatus: { status: 'LOGIN_REQUIRED' } };

const noSleep = async () => {};

test('a response needs OK status, a stream address and formats, or a live manifest', () => {
	assert.equal(isUsablePlayerResponse(good), true);
	assert.equal(isUsablePlayerResponse(noFormats), false);
	assert.equal(isUsablePlayerResponse(notOk), false);
	assert.equal(isUsablePlayerResponse(undefined), false);
	assert.equal(
		isUsablePlayerResponse({
			playabilityStatus: { status: 'OK' },
			streamingData: { hlsManifestUrl: 'https://example/live.m3u8' }
		}),
		true
	);
	assert.equal(
		isUsablePlayerResponse({ playabilityStatus: { status: 'OK' }, streamingData: {} }),
		false
	);
});

test('missing adaptive formats are requested again, with a new request each time', async () => {
	const answers = [noFormats, notOk, good];
	let calls = 0;
	const sleeps: number[] = [];
	const response = await fetchPlayerResponseWithRetry(
		async () => ({ data: answers[calls++], call: calls }),
		{ sleep: async (ms) => void sleeps.push(ms) }
	);
	assert.equal(calls, 3);
	assert.equal(response.call, 3);
	assert.equal(response.data, good);
	assert.equal(sleeps.length, 2);
	assert.ok(sleeps[1] > sleeps[0], 'the pause grows');
});

test('a usable first answer is not asked for twice', async () => {
	let calls = 0;
	await fetchPlayerResponseWithRetry(async () => ({ data: (calls++, good) }), { sleep: noSleep });
	assert.equal(calls, 1);
});

test('after three attempts the last answer is returned for the caller to report', async () => {
	let calls = 0;
	const response = await fetchPlayerResponseWithRetry(async () => ({ data: (calls++, notOk) }), {
		sleep: noSleep
	});
	assert.equal(calls, 3);
	assert.equal(response.data, notOk);
});

test('a failed request is retried, and its error is thrown when every attempt fails', async () => {
	let calls = 0;
	const recovered = await fetchPlayerResponseWithRetry(
		async () => {
			if (++calls === 1) throw new Error('network');
			return { data: good };
		},
		{ sleep: noSleep }
	);
	assert.equal(recovered.data, good);

	calls = 0;
	await assert.rejects(
		fetchPlayerResponseWithRetry(
			async () => {
				calls++;
				throw new Error('network');
			},
			{ sleep: noSleep }
		),
		/network/
	);
	assert.equal(calls, 3);
});

test('an aborted load stops retrying', async () => {
	const controller = new AbortController();
	let calls = 0;
	await assert.rejects(
		fetchPlayerResponseWithRetry(async () => ({ data: (calls++, noFormats) }), {
			signal: controller.signal,
			sleep: async () => controller.abort()
		})
	);
	assert.equal(calls, 1);
});
