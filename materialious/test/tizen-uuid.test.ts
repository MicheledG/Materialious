import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatUuidV4, randomUuid } from '../src/lib/uuid.ts';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('a UUID v4 is made from 16 bytes, with its version and variant set', () => {
	assert.equal(formatUuidV4(new Uint8Array(16)), '00000000-0000-4000-8000-000000000000');
	assert.equal(
		formatUuidV4(Uint8Array.from({ length: 16 }, (_, index) => index)),
		'00010203-0405-4607-8809-0a0b0c0d0e0f'
	);
});

test('anything but 16 bytes is refused', () => {
	assert.throws(() => formatUuidV4(new Uint8Array(15)), RangeError);
	assert.throws(() => formatUuidV4(new Uint8Array(17)), RangeError);
});

test('randomUuid is a UUID v4 where the browser has one', () => {
	const id = randomUuid();

	assert.match(id, UUID_V4);
	assert.notEqual(randomUuid(), id);
});
