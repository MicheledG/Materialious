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

const {
	activeProfileIdStore,
	listProfiles,
	profilesStore,
	removeProfile,
	setActiveProfile,
	signOutActiveProfile,
	upsertActiveProfile,
	writeProfileCredential
} = await import('../src/lib/profiles/store.js');
const { get } = await import('svelte/store');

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
	data.set('1:searchHistory', serialize(['risotto']));
	data.set('themeColor', serialize('#ff0000'));
	data.set('materialiousBackendUrl', serialize('https://backend.example'));

	removeProfile('1');

	assert.ok(!data.has('feedProfile'));
	assert.ok(!data.has('searchHistory'));
	assert.ok(!data.has('1:searchHistory'));
	assert.ok(data.has('themeColor'));
	assert.ok(data.has('materialiousBackendUrl'));
});

const server = 'https://backend.example';
const signIn = (username: string) =>
	upsertActiveProfile('materialious', { username, backendUrl: server });
const row = (id: string) => ({ ...alice, id, label: id, username: id });

test('another account signing in as #1 finds nothing learned, the same one finds it', () => {
	data.clear();
	profilesStore.set([alice]);
	setActiveProfile('1');
	data.set('1:feedProfile', serialize({ taste: 1 }));

	signIn('Alice');
	assert.ok(data.has('1:feedProfile'));

	signOutActiveProfile();
	signIn('bea');
	assert.ok(!data.has('1:feedProfile'));
});

test('the last saved sign-in, signed out, keeps its profile and its settings', () => {
	data.clear();
	profilesStore.set([row('abc')]);
	setActiveProfile('abc');
	data.set('abc:themeColor', serialize('#ff0000'));
	data.set('rawMasterKey', serialize('key'));

	signOutActiveProfile();

	assert.equal(get(activeProfileIdStore), 'abc');
	assert.deepEqual(
		listProfiles().map((profile) => profile.id),
		['abc']
	);
	assert.ok(data.has('abc:themeColor'));
	assert.ok(!data.has('rawMasterKey'));
});

test('signed out with another account saved, a profile leaves nothing behind', () => {
	data.clear();
	profilesStore.set([row('abc'), row('def')]);
	setActiveProfile('abc');
	data.set('def:materialiousAuthToken', serialize('token'));
	data.set('abc:themeColor', serialize('#ff0000'));
	data.set('abc:searchHistory', serialize(['risotto']));

	signOutActiveProfile();

	assert.deepEqual(
		listProfiles().map((profile) => profile.id),
		['def']
	);
	assert.deepEqual(
		[...data.keys()].filter((key) => key.startsWith('abc:')),
		[]
	);
});

test('an account filed as its Invidious link by a build before keeps what was learned', () => {
	data.clear();
	profilesStore.set([
		{
			id: '1',
			kind: 'invidious',
			label: 'ann',
			username: 'ann',
			instance: 'https://invidious.example',
			addedAt: 1
		}
	]);
	setActiveProfile('1');
	data.set('1:searchHistory', serialize(['risotto']));

	signIn('anna');

	assert.ok(data.has('1:searchHistory'));
	assert.equal(listProfiles()[0].kind, 'materialious');
});
