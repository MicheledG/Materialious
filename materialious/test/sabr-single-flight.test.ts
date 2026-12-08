// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { singleFlight } from '../src/lib/player/sabr/singleFlight.ts';

test('calls made while one runs share it', async () => {
	let runs = 0;
	let release!: () => void;
	const gate = new Promise<void>((resolve) => (release = resolve));
	const reload = singleFlight(async () => {
		runs++;
		await gate;
	});

	const first = reload();
	const second = reload();
	assert.equal(first, second);
	release();
	await Promise.all([first, second]);
	assert.equal(runs, 1);
});

test('the next call after one settles runs again, also after a failure', async () => {
	let runs = 0;
	const reload = singleFlight(async () => {
		runs++;
		if (runs === 1) throw new Error('first fails');
	});

	await assert.rejects(reload(), /first fails/);
	await reload();
	assert.equal(runs, 2);
});
