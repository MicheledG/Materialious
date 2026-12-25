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
let reloads = 0;
Object.assign(globalThis, {
	location: { reload: () => reloads++ },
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

const saveSignedInProfiles = () => {
	store.setActiveProfile('guest');
	data.clear();
	store.profilesStore.set([
		{ id: '1', label: 'Anna', kind: 'invidious', addedAt: 1 },
		{ id: '2', label: 'Bea', kind: 'invidious', addedAt: 2 }
	]);
	store.setActiveProfile('1');
	data.set('authToken', serialize('anna'));
	data.set('1:authToken', serialize('anna'));
	data.set('2:authToken', serialize('bea'));
};

test('signing out of or removing #1 leaves no copy of its sign-in', () => {
	for (const leave of [store.signOutActiveProfile, () => store.removeProfile('1')]) {
		saveSignedInProfiles();
		if (leave === store.signOutActiveProfile) data.delete('authToken');
		leave();
		assert.ok(!data.has('1:authToken'));
		assert.ok(!data.has('authToken'));
		assert.equal(data.get('2:authToken'), serialize('bea'));
	}
});

test('an abandoned sign-in takes the saved copy back into the live keys', () => {
	saveSignedInProfiles();
	data.set('authToken', serialize('half-signed-in'));
	store.restoreActiveCredentials();
	assert.equal(data.get('authToken'), serialize('anna'));
	assert.ok(!data.has('1:authToken'));
});

test('a switch made in another tab reloads this one, and its list is taken over', () => {
	saveSignedInProfiles();
	reloads = 0;
	data.set('profiles', serialize([{ id: '2', label: 'Bea', kind: 'invidious', addedAt: 2 }]));
	assert.equal(store.followOtherTabs(), false);
	assert.deepEqual(
		store.listProfiles().map((profile) => profile.id),
		['2']
	);

	data.set('activeProfile', serialize('2'));
	assert.equal(store.followOtherTabs(), true);
	assert.equal(reloads, 1);
});
