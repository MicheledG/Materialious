// A setting kept in step with the account (src/lib/externalSettings/bindStore.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, writable } from 'svelte/store';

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

function synced(write: (text: string) => Promise<void> = async () => {}) {
	const store = writable<Theme>({ color: 'default' });
	const account = { value: { color: 'first' }, read: async () => account.value };
	const writes: string[] = [];
	let sets = 0;
	store.subscribe(() => sets++);
	const bound = bindStoreToBackend(store, {
		read: () => account.read(),
		parse: (raw) => raw as Theme,
		write: (text) => {
			writes.push(text);
			return write(text);
		},
		serialize: (value) => JSON.stringify(value),
		enabled: () => true
	});
	const color = () => get(store).color;
	return { store, account, writes, bound, color, sets: () => sets };
}

test('a later read takes in what another device changed, and writes nothing', async () => {
	const { account, writes, bound, color, sets } = synced();
	const refresh = await bound;
	const before = sets();
	await refresh();
	assert.equal(sets(), before);
	account.value = { color: 'phone' };
	await refresh();
	assert.equal(color(), 'phone');
	assert.deepEqual(writes, []);
});

test('a later read never undoes a change made while it was out', async () => {
	const { store, account, bound, color } = synced();
	const refresh = await bound;
	let answer: (theme: Theme) => void = () => {};
	account.read = () => new Promise<Theme>((resolve) => (answer = resolve));
	const reading = refresh();
	store.set({ color: 'here' });
	await Promise.resolve();
	answer({ color: 'phone' });
	await reading;
	assert.equal(color(), 'here');
});

test('a change the account has not taken is kept by later reads', async () => {
	for (const write of [
		() => new Promise<void>(() => {}),
		() => Promise.reject(new Error('offline'))
	]) {
		const { store, account, bound, color } = synced(write);
		const refresh = await bound;
		store.set({ color: 'here' });
		account.value = { color: 'phone' };
		await refresh();
		assert.equal(color(), 'here');
	}
});
