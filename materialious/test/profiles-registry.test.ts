import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	defaultProfileLabel,
	parseProfiles,
	removeProfileById,
	renameProfileById,
	resolveActiveProfileId,
	sameAccount,
	uniqueProfileLabel,
	mergeDuplicateProfiles,
	upsertProfile
} from '../src/lib/profiles/registry.js';

const BACKEND = 'https://backend.example';
const INSTANCE = 'https://invidious.example';

function materialious(id, username, addedAt = 1) {
	return {
		id,
		label: username,
		kind: 'materialious',
		username,
		backendUrl: BACKEND,
		addedAt
	};
}

test('parseProfiles accepts an empty registry', () => {
	assert.deepEqual(parseProfiles(undefined), []);
	assert.deepEqual(parseProfiles(null), []);
	assert.deepEqual(parseProfiles([]), []);
});

test('parseProfiles reads a serialized registry, as storage may hand it over', () => {
	const raw = JSON.stringify([materialious('a', 'alice')]);
	assert.deepEqual(parseProfiles(raw), [materialious('a', 'alice')]);
});

test('parseProfiles skips entries it cannot use instead of failing the list', () => {
	const raw = [
		materialious('a', 'alice'),
		{ id: 'b', kind: 'materialious', label: 'no fields' },
		{ id: 'c', label: 'unknown kind', kind: 'youtube' },
		{ id: '', label: 'no id', kind: 'materialious' },
		'not a profile',
		materialious('a', 'duplicate id')
	];

	const profiles = parseProfiles(raw);
	assert.deepEqual(
		profiles.map((profile) => profile.id),
		['a', 'b']
	);
	assert.equal(profiles[1].label, 'no fields');
	assert.equal(profiles[1].username, undefined);
	assert.equal(profiles[1].backendUrl, undefined);
	// The first entry with an id wins; its facts are kept.
	assert.equal(profiles[0].username, 'alice');
});

test('parseProfiles gives an unnamed profile the default label and a numeric date', () => {
	const [profile] = parseProfiles([{ id: 'a', kind: 'invidious', label: '   ', addedAt: 'soon' }]);
	assert.equal(profile.label, defaultProfileLabel);
	assert.equal(profile.addedAt, 0);
});

test('upsertProfile adds a new profile', () => {
	const result = upsertProfile(
		[],
		'a',
		'materialious',
		{
			label: 'Alice',
			username: 'alice',
			backendUrl: BACKEND
		},
		100
	);

	assert.equal(result.id, 'a');
	assert.equal(result.replaced, false);
	assert.deepEqual(result.profiles, [
		{
			id: 'a',
			label: 'Alice',
			kind: 'materialious',
			username: 'alice',
			backendUrl: BACKEND,
			addedAt: 100
		}
	]);
});

test('upsertProfile replaces a profile with the same id, keeping it in place', () => {
	const before = [materialious('a', 'alice'), materialious('b', 'bob')];
	const result = upsertProfile(
		before,
		'a',
		'materialious',
		{
			label: 'Alice again',
			username: 'alice',
			backendUrl: BACKEND
		},
		500
	);

	assert.equal(result.replaced, false);
	assert.deepEqual(
		result.profiles.map((profile) => profile.id),
		['a', 'b']
	);
	assert.equal(result.profiles[0].label, 'Alice again');
});

test('upsertProfile folds a second save of the same account into the existing one', () => {
	const alice = materialious('a', 'alice', 10);
	const result = upsertProfile(
		[alice],
		'b',
		'materialious',
		{
			label: 'alice',
			username: 'ALICE',
			backendUrl: BACKEND
		},
		500
	);

	assert.equal(result.id, 'a');
	assert.equal(result.replaced, true);
	assert.equal(result.profiles.length, 1);
	assert.equal(result.profiles[0].id, 'a');
	// The original save time orders the list and must survive.
	assert.equal(result.profiles[0].addedAt, 10);
});

test('upsertProfile keeps accounts apart by server, username or kind', () => {
	const alice = materialious('a', 'alice');

	const otherServer = upsertProfile(
		[alice],
		'b',
		'materialious',
		{
			label: 'alice',
			username: 'alice',
			backendUrl: 'https://other.example'
		},
		2
	);
	assert.equal(otherServer.profiles.length, 2);

	const otherUser = upsertProfile(
		[alice],
		'c',
		'materialious',
		{
			label: 'bob',
			username: 'bob',
			backendUrl: BACKEND
		},
		3
	);
	assert.equal(otherUser.profiles.length, 2);

	const invidious = upsertProfile(
		[alice],
		'd',
		'invidious',
		{
			label: 'alice',
			username: 'alice',
			instance: INSTANCE
		},
		4
	);
	assert.equal(invidious.profiles.length, 2);
});

test('upsertProfile never matches a profile that has no username', () => {
	const unlabelled = { id: 'a', label: 'Profile', kind: 'materialious', addedAt: 1 };
	const result = upsertProfile([unlabelled], 'b', 'materialious', { label: 'Profile' }, 2);

	assert.equal(result.replaced, false);
	assert.equal(result.profiles.length, 2);
});

test('sameAccount compares Invidious accounts by instance and username', () => {
	const a = {
		id: 'a',
		label: 'a',
		kind: 'invidious',
		username: 'alice',
		instance: INSTANCE,
		addedAt: 1
	};
	const b = { ...a, id: 'b', username: 'Alice' };
	const otherInstance = { ...a, id: 'c', instance: 'https://iv2.example' };

	assert.equal(sameAccount(a, b), true);
	assert.equal(sameAccount(a, otherInstance), false);
	// A profile is not a duplicate of itself by account, only by id.
	assert.equal(sameAccount(a, a), false);
});

test('removeProfileById leaves the other profiles untouched', () => {
	const profiles = [materialious('a', 'alice'), materialious('b', 'bob')];
	assert.deepEqual(
		removeProfileById(profiles, 'a').map((profile) => profile.id),
		['b']
	);
	// Removing something absent changes nothing.
	assert.deepEqual(removeProfileById(profiles, 'missing'), profiles);
});

test('renameProfileById trims the label and ignores an empty one', () => {
	const profiles = [materialious('a', 'alice')];

	assert.equal(renameProfileById(profiles, 'a', '  Work  ')[0].label, 'Work');
	assert.equal(renameProfileById(profiles, 'a', '   ')[0].label, 'alice');
	// The original list is not mutated.
	assert.equal(profiles[0].label, 'alice');
});

test('resolveActiveProfileId keeps a saved choice that still exists', () => {
	const profiles = [materialious('a', 'alice', 1), materialious('b', 'bob', 2)];
	assert.equal(resolveActiveProfileId(profiles, 'a'), 'a');
});

test('resolveActiveProfileId falls back to the most recent profile', () => {
	const profiles = [materialious('a', 'alice', 1), materialious('b', 'bob', 2)];
	assert.equal(resolveActiveProfileId(profiles, 'gone'), 'b');
	assert.equal(resolveActiveProfileId(profiles, null), 'b');
	assert.equal(resolveActiveProfileId([], 'a'), null);
});

test('uniqueProfileLabel suffixes a label already in use', () => {
	const profiles = [materialious('a', 'Profile'), materialious('b', 'Profile (2)')];
	assert.equal(uniqueProfileLabel(profiles, 'Profile'), 'Profile (3)');
	assert.equal(uniqueProfileLabel(profiles, 'Work'), 'Work');
});

test('signing in again under a declared id drops the older copy of the account', () => {
	// "Add account" declared 'b'; the account that signs in is already saved as 'a'.
	const before = [
		materialious('a', 'alice', 10),
		{ id: 'b', label: 'Profile', kind: 'materialious', addedAt: 20 }
	];
	const result = upsertProfile(
		before,
		'b',
		'materialious',
		{ label: 'alice (2)', username: 'alice', backendUrl: BACKEND },
		30
	);

	assert.equal(result.id, 'b');
	assert.deepEqual(result.dropped, ['a']);
	assert.deepEqual(
		result.profiles.map((profile) => [profile.id, profile.label, profile.addedAt]),
		[['b', 'alice', 10]]
	);
});

test('the same server written with a trailing slash or other case is the same account', () => {
	const result = upsertProfile(
		[materialious('a', 'alice', 10)],
		'b',
		'materialious',
		{ label: 'alice', username: 'alice', backendUrl: `${BACKEND.toUpperCase()}/` },
		30
	);

	assert.equal(result.replaced, true);
	assert.equal(result.profiles.length, 1);
});

test('mergeDuplicateProfiles keeps the profile in use and reports the rest', () => {
	const duplicate = { ...materialious('p2', 'alice', 2), label: 'alice (2)' };
	const merged = mergeDuplicateProfiles(
		[materialious('1', 'alice', 1), duplicate, materialious('c', 'carol', 3)],
		'p2'
	);

	assert.deepEqual(merged.dropped, ['1']);
	assert.deepEqual(
		merged.profiles.map((profile) => [profile.id, profile.label]),
		[
			['p2', 'alice'],
			['c', 'carol']
		]
	);
});

test('mergeDuplicateProfiles prefers a profile that can still sign in over a newer one', () => {
	const merged = mergeDuplicateProfiles(
		[materialious('a', 'alice', 1), materialious('b', 'alice', 2)],
		'c',
		(id) => id === 'a'
	);

	assert.deepEqual(merged.dropped, ['b']);
	assert.equal(merged.profiles[0].id, 'a');
});

test('mergeDuplicateProfiles leaves distinct accounts and a clean list alone', () => {
	const list = [
		materialious('a', 'alice'),
		materialious('b', 'bob'),
		{ id: 'c', label: 'alice', kind: 'invidious', username: 'alice', instance: BACKEND, addedAt: 1 }
	];
	const merged = mergeDuplicateProfiles(list, 'a');

	assert.deepEqual(merged.dropped, []);
	assert.deepEqual(merged.profiles, list);
});
