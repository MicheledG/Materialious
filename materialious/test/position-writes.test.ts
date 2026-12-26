import assert from 'node:assert/strict';
import test from 'node:test';
import { createPositionWrites } from '../src/lib/player/positionWrites.ts';

test('a video left paused writes its position once', async () => {
	const log: string[] = [];
	const save = createPositionWrites(async (id, at) => void log.push(`${id} ${at}`));
	await save('a', 61.2);
	await save('a', 61.2);
	await save('a', 61.9);
	await save('a', 75);
	await save('b', 75);
	await save('a', 75);
	assert.deepEqual(log, ['a 61.2', 'a 75', 'b 75', 'a 75']);
});

test('a write that failed is sent again', async () => {
	let down = true;
	let sent = 0;
	const save = createPositionWrites(async () => {
		if (down) throw new Error('offline');
		sent++;
	});
	await assert.rejects(save('a', 30));
	down = false;
	await save('a', 30);
	await save('a', 30);
	assert.equal(sent, 1);
});

test('a video reopened paused writes nothing until it moves', async () => {
	const log: string[] = [];
	const save = createPositionWrites(async (id, at) => void log.push(`${id} ${at}`));
	save.holds('a', 1800);
	await save('a', 1800.2);
	await save('a', 1801);
	assert.deepEqual(log, ['a 1801']);
});
