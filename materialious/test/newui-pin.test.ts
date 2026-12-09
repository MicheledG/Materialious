import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	PIN_LOCKOUT_MS,
	PIN_MAX_FAILURES,
	afterAttempt,
	hasPin,
	isValidPin,
	makePinRecord,
	noAttempts,
	parsePins,
	pinLockedFor,
	verifyPin,
	withPin,
	withoutPin
} from '../src/lib/newui/pin.js';

// Few iterations: the hash is not under test here, the round trip is.
const FAST = 10;

test('a PIN is exactly four digits', () => {
	assert.ok(isValidPin('0000'));
	assert.ok(isValidPin('4821'));
	assert.ok(!isValidPin('482'));
	assert.ok(!isValidPin('48211'));
	assert.ok(!isValidPin('48a1'));
	assert.ok(!isValidPin(''));
});

test('the right PIN verifies and a wrong one does not', async () => {
	const record = await makePinRecord('4821', FAST);
	assert.ok(await verifyPin(record, '4821'));
	assert.ok(!(await verifyPin(record, '4822')));
	assert.ok(!(await verifyPin(record, 'abcd')));
	assert.ok(!(await verifyPin(undefined, '4821')));
});

test('the stored record holds a salt and a hash, never the PIN', async () => {
	const record = await makePinRecord('4821', FAST);
	assert.equal(record.iterations, FAST);
	assert.equal(record.salt.length, 32);
	assert.equal(record.hash.length, 64);
	assert.ok(!JSON.stringify(record).includes('4821'));
});

test('two records for the same PIN differ, by salt', async () => {
	const a = await makePinRecord('1234', FAST);
	const b = await makePinRecord('1234', FAST);
	assert.notEqual(a.salt, b.salt);
	assert.notEqual(a.hash, b.hash);
});

test('a PIN that is not four digits is refused', async () => {
	await assert.rejects(makePinRecord('12', FAST));
});

test('setting, replacing and removing a PIN touches only that profile', async () => {
	const first = await makePinRecord('1111', FAST);
	const second = await makePinRecord('2222', FAST);
	let pins = withPin({}, 'a', first);
	pins = withPin(pins, 'b', second);
	assert.ok(hasPin(pins, 'a') && hasPin(pins, 'b'));

	const replaced = withPin(pins, 'a', second);
	assert.equal(replaced.a, second);
	assert.equal(pins.a, first, 'the earlier map is not changed');

	const removed = withoutPin(pins, 'a');
	assert.ok(!hasPin(removed, 'a'));
	assert.ok(hasPin(removed, 'b'));
});

test('stored PINs are read back, and junk is dropped', async () => {
	const record = await makePinRecord('1234', FAST);
	assert.deepEqual(parsePins(JSON.stringify({ a: record })), { a: record });
	assert.deepEqual(parsePins({ a: record, b: { salt: 1 }, c: null }), { a: record });
	assert.deepEqual(parsePins('not json'), {});
	assert.deepEqual(parsePins(null), {});
	assert.deepEqual(parsePins([record]), {});
});

test('three wrong tries start a wait, and a right one clears the count', () => {
	let attempts = noAttempts;
	for (let i = 1; i < PIN_MAX_FAILURES; i++) {
		attempts = afterAttempt(attempts, false, 1000);
		assert.equal(pinLockedFor(attempts, 1000), 0);
	}
	attempts = afterAttempt(attempts, false, 1000);
	assert.equal(pinLockedFor(attempts, 1000), PIN_LOCKOUT_MS);
	assert.equal(pinLockedFor(attempts, 1000 + PIN_LOCKOUT_MS), 0);

	const partly = afterAttempt(afterAttempt(noAttempts, false, 5), false, 6);
	assert.deepEqual(afterAttempt(partly, true, 7), noAttempts);
});
