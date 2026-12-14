// A setting kept in step with the account (src/lib/externalSettings/bindStore.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writable } from 'svelte/store';

import { bindStoreToBackend } from '../src/lib/externalSettings/bindStore.js';

type Theme = { color: string };

function setup(stored: Theme | null) {
	const store = writable<Theme>({ color: 'default' });
	const writes: string[] = [];
	const done = bindStoreToBackend(store, {
		read: async () => stored,
		parse: (raw) => raw as Theme,
		write: async (text) => void writes.push(text),
		serialize: (value) => JSON.stringify(value),
		enabled: () => true
	});
	return { store, writes, done };
}

test('a fresh device that finds a stored object setting writes nothing', async () => {
	const { store, writes, done } = setup({ color: 'custom' });
	await done;
	let value: Theme | undefined;
	store.subscribe((v) => (value = v))();
	assert.equal(value?.color, 'custom');
	assert.deepEqual(writes, []);
});

test('a fresh device with nothing stored writes nothing', async () => {
	const { writes, done } = setup(null);
	await done;
	assert.deepEqual(writes, []);
});

test('a change made after the read is written once, and only when it differs', async () => {
	const { store, writes, done } = setup({ color: 'custom' });
	await done;
	store.set({ color: 'custom' });
	assert.deepEqual(writes, []);
	store.set({ color: 'blue' });
	store.set({ color: 'blue' });
	assert.deepEqual(writes, ['{"color":"blue"}']);
});

test('nothing is written while syncing is off', async () => {
	const store = writable<Theme>({ color: 'a' });
	const writes: string[] = [];
	await bindStoreToBackend(store, {
		read: async () => null,
		parse: (raw) => raw as Theme,
		write: async (text) => void writes.push(text),
		serialize: (value) => JSON.stringify(value),
		enabled: () => false
	});
	store.set({ color: 'b' });
	assert.deepEqual(writes, []);
});
