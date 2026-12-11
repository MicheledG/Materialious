// Run with: node --test test/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	REROLL_LIMIT,
	REROLL_WINDOW_MS,
	VISITOR_MAX_AGE_MS,
	VisitorStore,
	type VisitorStorage
} from '../src/lib/server/youtube/visitorStore.ts';

function setup(saved?: { visitorData?: string; at?: number }) {
	let now = 10 * VISITOR_MAX_AGE_MS;
	let stored = saved;
	let issued = 0;
	const fetched: string[] = [];
	const storage: VisitorStorage = {
		read: () => stored,
		write: (value) => {
			stored = value;
		}
	};
	const store = new VisitorStore({
		storage,
		now: () => now,
		fetchVisitor: async () => {
			const id = `visitor-${++issued}`;
			fetched.push(id);
			return id;
		}
	});
	return {
		store,
		fetched,
		stored: () => stored,
		advance: (ms: number) => {
			now += ms;
		},
		now: () => now
	};
}

test('with nothing saved, an identity is fetched once and saved', async () => {
	const t = setup();
	assert.equal(await t.store.get(), 'visitor-1');
	assert.equal(await t.store.get(), 'visitor-1');
	assert.deepEqual(t.fetched, ['visitor-1']);
	assert.equal(t.stored()?.visitorData, 'visitor-1');
});

test('a saved identity under a week old is used without asking YouTube', async () => {
	const t = setup();
	const saved = { visitorData: 'kept', at: t.now() - VISITOR_MAX_AGE_MS + 1000 };
	const again = setup(saved);
	assert.equal(await again.store.get(), 'kept');
	assert.deepEqual(again.fetched, []);
});

test('a saved identity a week old is replaced', async () => {
	const t = setup();
	const old = setup({ visitorData: 'stale', at: t.now() - VISITOR_MAX_AGE_MS - 1 });
	assert.equal(await old.store.get(), 'visitor-1');
});

test('an identity saved in the future is not trusted', async () => {
	const t = setup();
	const odd = setup({ visitorData: 'odd', at: t.now() + 10_000 });
	assert.equal(await odd.store.get(), 'visitor-1');
});

test('at most two rerolls in six hours, then again once the window passes', async () => {
	const t = setup();
	await t.store.get();
	assert.equal(await t.store.reroll(), true);
	assert.equal(await t.store.reroll(), true);
	assert.equal(REROLL_LIMIT, 2);
	assert.equal(await t.store.reroll(), false);
	assert.equal(await t.store.get(), 'visitor-3');
	t.advance(REROLL_WINDOW_MS + 1);
	assert.equal(await t.store.reroll(), true);
	assert.equal(await t.store.get(), 'visitor-4');
});

test('a reroll that gets no identity does not count and keeps the old one', async () => {
	let now = 0;
	let call = 0;
	const store = new VisitorStore({
		storage: { read: () => undefined, write: () => {} },
		now: () => now,
		fetchVisitor: async () => (++call === 1 ? 'first' : undefined)
	});
	assert.equal(await store.get(), 'first');
	assert.equal(await store.reroll(), false);
	assert.equal(await store.reroll(), false);
	assert.equal(await store.get(), 'first');
	now += 1;
});

test('a failing request or a failing disk never throws', async () => {
	const store = new VisitorStore({
		storage: {
			read: () => undefined,
			write: () => {
				throw new Error('read-only disk');
			}
		},
		fetchVisitor: async () => 'v'
	});
	assert.equal(await store.get(), 'v');
	const broken = new VisitorStore({
		storage: { read: () => undefined, write: () => {} },
		fetchVisitor: async () => {
			throw new Error('offline');
		}
	});
	assert.equal(await broken.get(), undefined);
});

test('concurrent lookups share one request', async () => {
	let calls = 0;
	const store = new VisitorStore({
		storage: { read: () => undefined, write: () => {} },
		fetchVisitor: async () => {
			calls++;
			await new Promise((resolve) => setTimeout(resolve, 5));
			return 'v';
		}
	});
	const [a, b] = await Promise.all([store.get(), store.get()]);
	assert.equal(a, 'v');
	assert.equal(b, 'v');
	assert.equal(calls, 1);
});
