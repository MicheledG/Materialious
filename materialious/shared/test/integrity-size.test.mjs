import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	integrityTokenBytes,
	isTrustedIntegritySize,
	mintPreferringTrusted,
	trustAttempts
} from '../dist/integritySize.js';

const token = (bytes) => Buffer.alloc(bytes, 1).toString('base64url');

test('the size is the decoded length, standard or URL-safe', () => {
	assert.equal(integrityTokenBytes(token(64)), 64);
	assert.equal(integrityTokenBytes(Buffer.alloc(66, 251).toString('base64')), 66);
	assert.equal(integrityTokenBytes(''), undefined);
	assert.equal(integrityTokenBytes('***'), undefined);
	assert.equal(integrityTokenBytes(undefined), undefined);
});

test('64 and 65 bytes are trusted, 66 and 68 are not, unknown is not held against a mint', () => {
	assert.equal(isTrustedIntegritySize(64), true);
	assert.equal(isTrustedIntegritySize(65), true);
	assert.equal(isTrustedIntegritySize(66), false);
	assert.equal(isTrustedIntegritySize(68), false);
	assert.equal(isTrustedIntegritySize(undefined), true);
});

test('a trusted first mint is used and nothing is asked again', async () => {
	let calls = 0;
	const best = await mintPreferringTrusted(async () => ({ n: ++calls, integrityBytes: 64 }), 3);
	assert.equal(best.n, 1);
	assert.equal(calls, 1);
});

test('an untrusted mint is asked again, and the smallest is kept when none is trusted', async () => {
	const sizes = [68, 66, 68];
	let calls = 0;
	const best = await mintPreferringTrusted(async () => ({ n: calls, integrityBytes: sizes[calls++] }), 3);
	assert.equal(calls, 3);
	assert.equal(best.integrityBytes, 66);
	assert.equal(best.n, 1);
});

test('the search stops at the first trusted mint', async () => {
	const sizes = [68, 65, 64];
	let calls = 0;
	const best = await mintPreferringTrusted(async () => ({ integrityBytes: sizes[calls++] }), 3);
	assert.equal(calls, 2);
	assert.equal(best.integrityBytes, 65);
});

test('the number of tries is configurable and bounded', () => {
	assert.equal(trustAttempts(undefined), 2);
	assert.equal(trustAttempts('1'), 1);
	assert.equal(trustAttempts('4'), 4);
	assert.equal(trustAttempts('99'), 5);
	assert.equal(trustAttempts('nope'), 2);
	assert.equal(trustAttempts('0'), 2);
});
