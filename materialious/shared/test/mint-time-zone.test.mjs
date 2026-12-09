import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mintTimeZone } from '../dist/browserRuntime.js';

test('a process running in UTC mints under a named zone', () => {
	for (const utc of ['UTC', 'Etc/UTC', 'GMT', 'Etc/GMT', 'utc']) {
		assert.equal(mintTimeZone(utc, undefined), 'Europe/Rome', utc);
	}
});

test('a process in any other zone mints as it is', () => {
	for (const zone of ['Europe/Rome', 'America/New_York', 'Europe/London', 'Asia/Tokyo']) {
		assert.equal(mintTimeZone(zone, undefined), undefined, zone);
	}
});

test('the zone can be chosen or switched off', () => {
	assert.equal(mintTimeZone('UTC', 'Asia/Tokyo'), 'Asia/Tokyo');
	assert.equal(mintTimeZone('UTC', 'none'), undefined);
});
