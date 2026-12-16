import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readChannelSnapshot, saveChannelSnapshot } from '../src/lib/feed/channelSnapshot.js';

type Row = { id: string; savedAt: number; videos: unknown[]; extra?: unknown };

function table() {
	const rows = new Map<string, Row>();
	return {
		rows,
		put: async (row: Row) => void rows.set(row.id, row),
		get: async (id: string) => rows.get(id),
		delete: async (id: string) => void rows.delete(id),
		toArray: async () => [...rows.values()]
	};
}

const videos = (count: number) => Array.from({ length: count }, (_, i) => ({ videoId: `v${i}` }));

test('a channel reads back with its header, capped at sixty videos', async () => {
	const db = table();
	await saveChannelSnapshot(db, 'UC_a', { author: 'A' }, videos(80));
	const back = await readChannelSnapshot<{ videoId: string }, { author: string }>(db, 'UC_a');
	assert.equal(back?.videos.length, 60);
	assert.equal(back?.channel.author, 'A');
});

test('another channel is another snapshot, and an unknown one is none', async () => {
	const db = table();
	await saveChannelSnapshot(db, 'UC_a', { author: 'A' }, videos(3));
	assert.equal(await readChannelSnapshot(db, 'UC_b'), null);
});

test('an empty page never replaces the saved one', async () => {
	const db = table();
	await saveChannelSnapshot(db, 'UC_a', { author: 'A' }, videos(3));
	await saveChannelSnapshot(db, 'UC_a', { author: 'A' }, []);
	assert.equal((await readChannelSnapshot(db, 'UC_a'))?.videos.length, 3);
});

test('only the twenty last opened channels stay, and other snapshots are left alone', async () => {
	const db = table();
	await db.put({ id: 'subscription', savedAt: 0, videos: videos(1) });
	for (let i = 0; i < 23; i++)
		await saveChannelSnapshot(db, `UC_${i}`, { author: `${i}` }, videos(2), 1000 + i);
	assert.equal(await readChannelSnapshot(db, 'UC_0'), null);
	assert.equal(await readChannelSnapshot(db, 'UC_2'), null);
	assert.notEqual(await readChannelSnapshot(db, 'UC_3'), null);
	assert.notEqual(await readChannelSnapshot(db, 'UC_22'), null);
	assert.ok(db.rows.has('subscription'));
	assert.equal(db.rows.size, 21);
});

test('a failing database reads as no snapshot', async () => {
	const broken = {
		put: async () => Promise.reject(new Error('full')),
		get: async () => Promise.reject(new Error('blocked')),
		delete: async () => undefined,
		toArray: async () => []
	};
	await saveChannelSnapshot(broken, 'UC_a', { author: 'A' }, videos(2));
	assert.equal(await readChannelSnapshot(broken, 'UC_a'), null);
});
