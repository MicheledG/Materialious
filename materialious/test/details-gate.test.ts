import assert from 'node:assert/strict';
import test from 'node:test';

import { detailsGate, detailsGateClosed, openDetailsGate } from '../src/lib/player/detailsGate.ts';

test('the gate holds until the player opens it', async () => {
	let passed = false;
	const waiting = detailsGate('a-video', 5000).then(() => (passed = true));
	await new Promise((resolve) => setTimeout(resolve, 20));
	assert.equal(passed, false);
	assert.equal(detailsGateClosed('a-video'), true);
	openDetailsGate('a-video');
	await waiting;
	assert.equal(passed, true);
	assert.equal(detailsGateClosed('a-video'), false);
});

test('the cap lets the details through when the player never starts', async () => {
	await detailsGate('stuck-video', 30);
	assert.equal(detailsGateClosed('stuck-video'), false);
});

test('opening a gate nobody waits on does nothing, and the next load is gated again', async () => {
	openDetailsGate('early');
	let passed = false;
	const waiting = detailsGate('early', 5000).then(() => (passed = true));
	await new Promise((resolve) => setTimeout(resolve, 20));
	assert.equal(passed, false);
	openDetailsGate('early');
	await waiting;
});

test('two waiters for one video share a gate', async () => {
	const first = detailsGate('shared', 5000);
	const second = detailsGate('shared', 5000);
	assert.equal(first, second);
	openDetailsGate('shared');
	await first;
});
