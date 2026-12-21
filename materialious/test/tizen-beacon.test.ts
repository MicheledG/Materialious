import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	beaconEnabled,
	beaconScript,
	beaconUrl,
	defaultBeaconUrl
} from '../scripts/tizenBeacon.mjs';

test('the beacon is off unless the build asks for it', () => {
	assert.equal(beaconEnabled({}), false);
	assert.equal(beaconEnabled({ TIZEN_DEBUG_BEACON: '0' }), false);
	assert.equal(beaconEnabled({ TIZEN_DEBUG_BEACON: '1' }), true);
});

test('the beacon posts to the configured listener, else the default one', () => {
	assert.equal(beaconUrl({}), defaultBeaconUrl);
	assert.equal(beaconUrl({ TIZEN_BEACON_URL: 'http://10.0.0.2:1/log' }), 'http://10.0.0.2:1/log');
	assert.ok(beaconScript('http://10.0.0.2:1/log').includes('"http://10.0.0.2:1/log"'));
});

test('the beacon script is plain ES5 that parses', () => {
	const script = beaconScript(defaultBeaconUrl);
	assert.doesNotThrow(() => new Function(script));
	assert.doesNotMatch(script, /=>|\blet\b|\bconst\b|`|\?\./);
});

test('the beacon reports codec support and the playback sample (variant and dropped frames)', () => {
	const script = beaconScript(defaultBeaconUrl);
	assert.match(script, /send\('codecs'/);
	assert.match(script, /send\('playback'/);
	assert.match(script, /getVideoPlaybackQuality/);
	assert.match(script, /droppedVideoFrames/);
	assert.match(script, /videoCodec/);
	assert.match(script, /frameRate/);
	assert.match(script, /window\.__tizenBeacon = true/);
});

test('the beacon hands the player a sender for the start-up and skip lines, with budgets of their own', () => {
	const script = beaconScript(defaultBeaconUrl);
	assert.match(script, /window\.__tizenBeaconSend = send/);
	assert.match(script, /kind === 'startup' \|\| kind === 'skips'/);
});
