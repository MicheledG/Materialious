import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serialize } from '@macfja/serializer';

const data = new Map<string, string>();
const localStorage = {
	getItem: (key: string) => data.get(key) ?? null,
	setItem: (key: string, value: string) => void data.set(key, value),
	removeItem: (key: string) => void data.delete(key)
};
Object.assign(globalThis, { window: { localStorage, addEventListener: () => {} } });
Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true });

const alice = {
	id: '1',
	kind: 'materialious',
	label: 'alice',
	username: 'alice',
	backendUrl: 'https://backend.example',
	addedAt: 1
};
data.set('profiles', serialize([alice]));
data.set('activeProfile', serialize('reserved'));

const { removeProfile, upsertActiveProfile, writeProfileCredential } =
	await import('../src/lib/profiles/store.js');

test('adding an account already saved leaves nothing under the reserved id', () => {
	writeProfileCredential('reserved', 'materialiousAuthToken', 'token');
	// The live keys hold the sign-in; the slot above is written through the active profile's.
	data.set('reserved:materialiousAuthToken', serialize('token'));
	data.set('reserved:themeColor', serialize('#00ff00'));

	const saved = upsertActiveProfile('materialious', {
		username: 'alice',
		backendUrl: 'https://backend.example'
	});

	assert.equal(saved.id, '1');
	assert.deepEqual(
		[...data.keys()].filter((key) => key.startsWith('reserved:')),
		[]
	);
});

test('removing profile #1 takes what was learned about its owner, not the device settings', () => {
	data.set('feedProfile', serialize({ taste: 1 }));
	data.set('searchHistory', serialize(['risotto']));
	data.set('themeColor', serialize('#ff0000'));
	data.set('materialiousBackendUrl', serialize('https://backend.example'));

	removeProfile('1');

	assert.ok(!data.has('feedProfile'));
	assert.ok(!data.has('searchHistory'));
	assert.ok(data.has('themeColor'));
	assert.ok(data.has('materialiousBackendUrl'));
});
