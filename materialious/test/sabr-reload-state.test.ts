// Run with: node --test test/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SabrStreamingAdapter } from 'googlevideo/sabr-streaming-adapter';

import { resetSabrPlaybackState } from '../src/lib/player/sabr/reloadState.ts';

test('a reload drops the cookie and contexts of the old playback on a real adapter', () => {
	const adapter = new SabrStreamingAdapter({
		playerAdapter: {
			getPlayerTime: () => 0,
			getPlaybackRate: () => 1,
			getBandwidthEstimate: () => 0,
			dispose: () => {}
		} as never,
		clientInfo: { clientName: 1, clientVersion: '2.0' }
	}) as unknown as Record<string, unknown>;
	assert.ok('lastPlaybackCookie' in adapter, 'googlevideo still names its cookie field');

	adapter.lastPlaybackCookie = { resumeState: 1 };
	(adapter.sabrContexts as Map<number, unknown>).set(1, {});
	(adapter.activeSabrContextTypes as Set<number>).add(1);

	resetSabrPlaybackState(adapter);

	assert.equal(adapter.lastPlaybackCookie, undefined);
	assert.equal((adapter.sabrContexts as Map<number, unknown>).size, 0);
	assert.equal((adapter.activeSabrContextTypes as Set<number>).size, 0);
	(adapter as unknown as { dispose(): void }).dispose();
});

test('a reload on state with no cookie or contexts is harmless', () => {
	assert.doesNotThrow(() => resetSabrPlaybackState({}));
});
