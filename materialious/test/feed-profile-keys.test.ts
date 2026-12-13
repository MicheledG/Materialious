import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { MAX_PROFILE_BYTES } from '../src/lib/feed/engine/constants.ts';
import { joinChunks, splitChunks } from '../src/lib/feed/engine/profile.ts';
import { feedProfileKeys } from '../src/lib/feed/profileKeys.ts';
import { planWrites } from '../src/lib/feed/homeModel.ts';

test('the allowed keys are feedProfile.0 to .29 and .n', () => {
	assert.equal(feedProfileKeys.length, 31);
	assert.equal(feedProfileKeys[0], 'feedProfile.0');
	assert.equal(feedProfileKeys[29], 'feedProfile.29');
	assert.equal(feedProfileKeys[30], 'feedProfile.n');
});

test('the largest profile writes only allowed keys', () => {
	const { rows } = planWrites('x'.repeat(MAX_PROFILE_BYTES), 0);
	for (const [key] of rows) assert.ok(feedProfileKeys.includes(key), key);
	assert.equal(joinChunks(splitChunks('x'.repeat(MAX_PROFILE_BYTES))).length, MAX_PROFILE_BYTES);
});

test('the server allowlist includes the profile keys', () => {
	const source = readFileSync(
		new URL('../src/lib/externalSettings/settings.ts', import.meta.url),
		'utf8'
	);
	assert.match(source, /\.\.\.feedProfileKeys/);
});
