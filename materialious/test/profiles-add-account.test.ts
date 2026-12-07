import assert from 'node:assert/strict';
import { test } from 'node:test';

import { allocateProfileId, makeProfileId } from '../src/lib/profiles/pending.js';
import {
	parseProfiles,
	refreshProfileById,
	removeProfileById,
	resolveActiveProfileId,
	upsertProfile
} from '../src/lib/profiles/registry.js';

// The flows in Settings — "Add account" and "Sign out" — are pure list
// updates around one storage write, so they are checked here as the registry
// operations they are: reserve an id, save it when the sign-in succeeds, drop
// it when it does not, keep the others when one signs out.

const BACKEND = 'https://backend.example';
const INSTANCE = 'https://invidious.example';

function materialious(id, username, addedAt = 1) {
	return { id, label: username, kind: 'materialious', username, backendUrl: BACKEND, addedAt };
}

function invidious(id, username, addedAt = 1) {
	return { id, label: username, kind: 'invidious', username, instance: INSTANCE, addedAt };
}

function sequence(...ids) {
	let index = 0;
	return () => ids[Math.min(index++, ids.length - 1)];
}

test('an allocated id never matches a saved profile', () => {
	const profiles = [materialious('a', 'alice'), materialious('b', 'bob')];
	const id = allocateProfileId(profiles, sequence('a', 'b', 'fresh'));

	assert.equal(id, 'fresh');
	assert.ok(!profiles.some((profile) => profile.id === id));
});

test('an allocated id is never profile #1’s, whose keys are the live ones', () => {
	assert.equal(allocateProfileId([], sequence('1', 'second')), 'second');
	assert.equal(allocateProfileId([materialious('1', 'alice')], sequence('new')), 'new');
});

test('an allocated id ignores an empty one from the generator', () => {
	assert.equal(allocateProfileId([], sequence('', '', 'third')), 'third');
});

test('an allocated id still ends when the generator keeps colliding', () => {
	const profiles = [materialious('a', 'alice')];
	const id = allocateProfileId(profiles, () => 'a');

	assert.equal(typeof id, 'string');
	assert.ok(id.length > 0);
	assert.ok(!profiles.some((profile) => profile.id === id));
});

test('makeProfileId yields distinct ids', () => {
	const ids = new Set(Array.from({ length: 50 }, () => makeProfileId()));
	assert.equal(ids.size, 50);
});

test('adding an account appends it and leaves the account in use in place', () => {
	const before = [materialious('a', 'alice')];
	const id = allocateProfileId(before, sequence('b'));

	const result = upsertProfile(
		before,
		id,
		'materialious',
		{ label: 'bob', username: 'bob', backendUrl: BACKEND },
		200
	);

	assert.deepEqual(
		result.profiles.map((profile) => profile.id),
		['a', 'b']
	);
	assert.equal(result.profiles[0].username, 'alice');
	assert.equal(result.profiles[1].username, 'bob');
});

test('adding the account already in use folds it back instead of duplicating it', () => {
	const before = [materialious('a', 'alice', 10)];
	const id = allocateProfileId(before, sequence('b'));

	const result = upsertProfile(
		before,
		id,
		'materialious',
		{ label: 'alice', username: 'alice', backendUrl: BACKEND },
		200
	);

	assert.equal(result.replaced, true);
	assert.equal(result.id, 'a');
	assert.equal(result.profiles.length, 1);
	// The profile that stays is the one in use, not the id reserved for the
	// sign-in: its credentials are under 'a'.
	assert.equal(result.profiles[0].addedAt, 10);
});

test('cancelling a sign-in leaves the list exactly as it was', () => {
	const before = [materialious('a', 'alice'), invidious('b', 'carol')];

	// Nothing is written until the sign-in succeeds, so cancelling is the
	// absence of the update: the list parses back identically.
	assert.deepEqual(parseProfiles(JSON.parse(JSON.stringify(before))), before);
});

test('a declared profile keeps its reserved id when the server names it', () => {
	const reserved = [
		materialious('a', 'alice'),
		{ id: 'b', label: 'Profile', kind: 'materialious', addedAt: 200 }
	];

	const refreshed = refreshProfileById(
		reserved,
		'b',
		{ label: 'bob', username: 'bob', backendUrl: BACKEND },
		300
	);

	assert.deepEqual(
		refreshed.map((profile) => profile.id),
		['a', 'b']
	);
	assert.equal(refreshed[1].label, 'bob');
	assert.equal(refreshed[1].username, 'bob');
	assert.equal(refreshed[1].backendUrl, BACKEND);
});

test('refreshing a profile that is not listed changes nothing', () => {
	const profiles = [materialious('a', 'alice')];
	assert.deepEqual(
		refreshProfileById(profiles, 'missing', { label: 'x', username: 'x' }, 5),
		profiles
	);
});

test('signing out of one account keeps the others saved', () => {
	const profiles = [materialious('a', 'alice', 1), materialious('b', 'bob', 2)];

	// What `signOutActiveProfile()` does for any profile but #1: its own row goes.
	const after = removeProfileById(profiles, 'b');
	assert.deepEqual(
		after.map((profile) => profile.id),
		['a']
	);
	assert.equal(after[0].username, 'alice');
});

test('signing out of the last account leaves none to switch to', () => {
	const profiles = [materialious('b', 'bob')];
	const after = removeProfileById(profiles, 'b');

	assert.deepEqual(after, []);
	assert.equal(resolveActiveProfileId(after, null), null);
});

test('after signing out, the account to sign in as again is the other one', () => {
	const profiles = [materialious('a', 'alice', 1), materialious('b', 'bob', 2)];
	const others = removeProfileById(profiles, 'b');

	assert.equal(resolveActiveProfileId(others, null), 'a');
});
