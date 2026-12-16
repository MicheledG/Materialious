import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	readChannelTabSnapshot,
	saveChannelTabSnapshot
} from '../src/lib/feed/channelTabSnapshot.js';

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

const items = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `i${i}` }));

test('a tab reads back as videos or as playlists, capped at sixty', async () => {
	const db = table();
	await saveChannelTabSnapshot(db, 'UC_a', 'shorts', { videos: items(80) });
	await saveChannelTabSnapshot(db, 'UC_a', 'playlists', { playlists: items(5) });
	const shorts = await readChannelTabSnapshot(db, 'UC_a', 'shorts');
	const lists = await readChannelTabSnapshot(db, 'UC_a', 'playlists');
	assert.ok(shorts && 'videos' in shorts && shorts.videos.length === 60);
	assert.ok(lists && 'playlists' in lists && lists.playlists.length === 5);
});

test('each channel and tab is a snapshot of its own, and an unknown one is none', async () => {
	const db = table();
	await saveChannelTabSnapshot(db, 'UC_a', 'shorts', { videos: items(2) });
	assert.equal(await readChannelTabSnapshot(db, 'UC_a', 'streams'), null);
	assert.equal(await readChannelTabSnapshot(db, 'UC_b', 'shorts'), null);
});

test('an empty page never replaces the saved one', async () => {
	const db = table();
	await saveChannelTabSnapshot(db, 'UC_a', 'streams', { videos: items(3) });
	await saveChannelTabSnapshot(db, 'UC_a', 'streams', { videos: [] });
	const back = await readChannelTabSnapshot(db, 'UC_a', 'streams');
	assert.ok(back && 'videos' in back && back.videos.length === 3);
});

test('only the sixty last opened tabs stay, and the Videos snapshots are left alone', async () => {
	const db = table();
	await db.put({ id: 'channel:UC_a', savedAt: 0, videos: items(1) });
	for (let i = 0; i < 63; i++)
		await saveChannelTabSnapshot(db, `UC_${i}`, 'shorts', { videos: items(1) }, 1000 + i);
	assert.equal(await readChannelTabSnapshot(db, 'UC_0', 'shorts'), null);
	assert.notEqual(await readChannelTabSnapshot(db, 'UC_3', 'shorts'), null);
	assert.ok(db.rows.has('channel:UC_a'));
	assert.equal(db.rows.size, 61);
});

test('a failing database reads as no snapshot', async () => {
	const broken = { get: async () => Promise.reject(new Error('blocked')) };
	assert.equal(await readChannelTabSnapshot(broken, 'UC_a', 'shorts'), null);
});
