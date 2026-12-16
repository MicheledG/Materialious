import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	readSubscriptionSnapshot,
	saveSubscriptionSnapshot
} from '../src/lib/feed/subscriptionSnapshot.js';

function table() {
	const rows = new Map<string, { id: string; savedAt: number; videos: unknown[] }>();
	return {
		rows,
		put: async (row: { id: string; savedAt: number; videos: unknown[] }) =>
			void rows.set(row.id, row),
		get: async (id: string) => rows.get(id),
		delete: async (id: string) => void rows.delete(id),
		toArray: async () => [...rows.values()]
	};
}

test('a saved feed reads back, capped at one page', async () => {
	const db = table();
	await saveSubscriptionSnapshot(
		db,
		Array.from({ length: 130 }, (_, i) => ({ videoId: `v${i}` }))
	);
	const back = await readSubscriptionSnapshot<{ videoId: string }>(db);
	assert.equal(back?.length, 100);
	assert.equal(back?.[0].videoId, 'v0');
});

test('an empty feed never replaces the saved one', async () => {
	const db = table();
	await saveSubscriptionSnapshot(db, [{ videoId: 'a' }]);
	await saveSubscriptionSnapshot(db, []);
	assert.deepEqual(await readSubscriptionSnapshot(db), [{ videoId: 'a' }]);
});

test('nothing saved, or a failing database, reads as no snapshot', async () => {
	assert.equal(await readSubscriptionSnapshot(table()), null);
	const broken = {
		put: async () => Promise.reject(new Error('full')),
		get: async () => Promise.reject(new Error('blocked')),
		delete: async () => undefined,
		toArray: async () => []
	};
	await saveSubscriptionSnapshot(broken, [{ videoId: 'a' }]);
	assert.equal(await readSubscriptionSnapshot(broken), null);
});
