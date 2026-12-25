import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serialize } from '@macfja/serializer';

const data = new Map<string, string>();
const localStorage = {
	getItem: (key: string) => data.get(key) ?? null,
	setItem: (key: string, value: string) => void data.set(key, `${value}`),
	removeItem: (key: string) => void data.delete(key),
	key: (index: number) => [...data.keys()][index] ?? null,
	get length() {
		return data.size;
	}
};
Object.assign(globalThis, {
	localStorage,
	window: { localStorage, addEventListener: () => {}, removeEventListener: () => {} }
});
data.set('authToken', serialize('anna'));

const store = await import('../src/lib/profiles/store.ts');

test('a saved sign-in has one copy, and empty live keys never replace it', () => {
	store.setActiveProfile('1');
	store.persistActiveCredentials();
	store.setActiveProfile('2');
	assert.ok(store.hasSavedCredentials('1'));

	// The device is left on #1 with its live keys empty, as after signing out of another profile.
	data.delete('authToken');
	store.setActiveProfile('1');
	store.persistActiveCredentials();
	assert.ok(data.has('1:authToken'));

	store.setActiveProfile('guest');
	store.loadProfileCredentials('1');
	assert.equal(data.get('authToken'), serialize('anna'));
	assert.ok(!data.has('1:authToken'));
});
