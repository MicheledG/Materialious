import assert from 'node:assert/strict';
import test from 'node:test';
import { readOnReturn, returnPosition } from '../src/lib/player/returnPosition.ts';

const left = { at: 120.4, time: 1_000_000 };
const saved = (progress: number, after: number) => ({
	progress,
	lengthSeconds: 3600,
	watched: new Date(left.time + after)
});

test('a video watched further elsewhere comes back at the account position', () => {
	assert.deepEqual(returnPosition(left, saved(1800, 60_000)), { start: 1800, held: true });
});

test('a video finished elsewhere starts over', () => {
	assert.deepEqual(returnPosition(left, saved(3595, 60_000)), { start: 0, held: true });
});

test('the write made on leaving keeps the place', () => {
	assert.deepEqual(returnPosition(left, saved(120, 100)), { start: 120.4, held: true });
});

test('a write from here that never arrived is sent again', () => {
	assert.deepEqual(returnPosition(left, saved(60, -60_000)), { start: 120.4, held: false });
});

test('without an answer the place is kept and nothing is written over the account', () => {
	assert.deepEqual(returnPosition(left, undefined), { start: 120.4, held: true });
});

test('a read refused while the network wakes is tried again', async () => {
	let tries = 0;
	const read = async () => {
		if (++tries < 3) throw new Error('offline');
		return 'entry';
	};
	assert.equal(await readOnReturn(read, 500, 1), 'entry');
	assert.equal(tries, 3);
});

test('a read that does not answer in time is given up', async () => {
	assert.equal(await readOnReturn(() => new Promise(() => {}), 10, 1), undefined);
});
