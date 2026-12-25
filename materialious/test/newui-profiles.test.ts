import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	GUEST_PROFILE_ID,
	addToBook,
	avatarHue,
	avatarInitial,
	chooseProfile,
	currentId,
	isGuest,
	pickerRows,
	removeFromBook,
	renameInBook,
	shouldShowPicker,
	switchInBook,
	type Book
} from '../src/lib/newui/book.js';
import { filterFeed, channelsWithNewVideos, newFirst } from '../src/lib/newui/feedFilter.js';

const BACKEND = 'https://backend.example';
const pin = { salt: 'aa', hash: 'bb', iterations: 1 };

function empty(): Book {
	return { profiles: [], activeId: null, pins: {} };
}

function withTwo(): Book {
	let book = empty();
	book = addToBook(book, '1', 'materialious', { username: 'anna', backendUrl: BACKEND }, 1).book;
	book = addToBook(book, 'b', 'materialious', { username: 'luca', backendUrl: BACKEND }, 2).book;
	return book;
}

test('adding a profile lists it once, and the same account again keeps its id', () => {
	const first = addToBook(
		empty(),
		'a',
		'materialious',
		{ username: 'anna', backendUrl: BACKEND },
		1
	);
	assert.equal(first.book.profiles.length, 1);
	assert.equal(first.book.profiles[0].label, 'anna');

	const again = addToBook(
		first.book,
		'x',
		'materialious',
		{ username: 'ANNA', backendUrl: BACKEND },
		5
	);
	assert.equal(again.book.profiles.length, 1);
	assert.equal(again.id, 'a');
});

test('two accounts with the same name get distinct labels', () => {
	let book = addToBook(
		empty(),
		'a',
		'materialious',
		{ username: 'sam', backendUrl: BACKEND },
		1
	).book;
	book = addToBook(
		book,
		'b',
		'materialious',
		{ username: 'sam', backendUrl: 'https://other.example' },
		2
	).book;
	assert.deepEqual(
		book.profiles.map((profile) => profile.label),
		['sam', 'sam (2)']
	);
});

test('the active profile is profile #1 until a choice is made', () => {
	assert.equal(currentId(empty()), '1');
	assert.equal(currentId(switchInBook(empty(), 'b')), 'b');
});

test('choosing the profile in use stays; another one switches', () => {
	const book = withTwo();
	assert.deepEqual(chooseProfile(book, '1', new Set()), { kind: 'stay' });
	assert.deepEqual(chooseProfile(book, 'b', new Set()), { kind: 'switch', id: 'b' });
	assert.deepEqual(chooseProfile(book, 'nope', new Set()), { kind: 'unknown' });
});

test('a profile with a PIN asks for it first, until it was entered this session', () => {
	const book = { ...withTwo(), pins: { b: pin } };
	assert.deepEqual(chooseProfile(book, 'b', new Set()), { kind: 'pin', id: 'b' });
	assert.deepEqual(chooseProfile(book, 'b', new Set(['b'])), { kind: 'switch', id: 'b' });
});

test('guest is always reachable and never listed in the registry', () => {
	const book = withTwo();
	assert.deepEqual(chooseProfile(book, GUEST_PROFILE_ID, new Set()), {
		kind: 'switch',
		id: GUEST_PROFILE_ID
	});
	const asGuest = switchInBook(book, GUEST_PROFILE_ID);
	assert.ok(isGuest(asGuest));
	assert.ok(!asGuest.profiles.some((profile) => profile.id === GUEST_PROFILE_ID));
	assert.deepEqual(chooseProfile(asGuest, GUEST_PROFILE_ID, new Set()), { kind: 'stay' });
	assert.ok(!pickerRows(asGuest, 'Account').some((row) => row.active));
});

test('removing a profile drops its PIN and hands over when it was in use', () => {
	const book = switchInBook({ ...withTwo(), pins: { b: pin } }, 'b');
	const removed = removeFromBook(book, 'b');
	assert.deepEqual(
		removed.profiles.map((profile) => profile.id),
		['1']
	);
	assert.deepEqual(removed.pins, {});
	assert.equal(currentId(removed), '1');

	const other = removeFromBook({ ...withTwo(), pins: { b: pin } }, '1');
	assert.equal(currentId(other), 'b', 'removing a profile not in use leaves the choice alone');
	assert.deepEqual(other.pins, { b: pin });
});

test('renaming changes the label only', () => {
	const renamed = renameInBook(withTwo(), 'b', '  Luca ');
	assert.equal(renamed.profiles[1].label, 'Luca');
	assert.equal(renamed.profiles[1].username, 'luca');
	assert.equal(renameInBook(withTwo(), 'b', '   ').profiles[1].label, 'luca');
});

test('the picker opens when there is a choice or a lock, once per session', () => {
	assert.ok(!shouldShowPicker(empty(), false));
	assert.ok(!shouldShowPicker({ ...empty(), profiles: withTwo().profiles.slice(0, 1) }, false));
	assert.ok(shouldShowPicker(withTwo(), false));
	assert.ok(!shouldShowPicker(withTwo(), true));

	const locked = { ...withTwo(), profiles: withTwo().profiles.slice(0, 1), pins: { '1': pin } };
	assert.ok(shouldShowPicker(locked, false));
});

test('the list always shows the account in use, even before the server named it', () => {
	const rows = pickerRows(empty(), 'Account');
	assert.equal(rows.length, 1);
	assert.ok(rows[0].active);
	assert.equal(rows[0].label, 'Account');

	const two = pickerRows({ ...withTwo(), pins: { b: pin } }, 'Account');
	assert.deepEqual(
		two.map((row) => [row.id, row.active, row.locked]),
		[
			['1', true, false],
			['b', false, true]
		]
	);
});

test('an avatar has an initial and a stable colour', () => {
	assert.equal(avatarInitial(' luca'), 'L');
	assert.equal(avatarInitial(''), '?');
	assert.equal(avatarHue('Luca'), avatarHue(' luca '));
	assert.ok(avatarHue('Anna') >= 0 && avatarHue('Anna') < 360);
});

test('the feed chips filter by day, live and shorts', () => {
	const now = 1_000_000;
	const items = [
		{ type: 'video', lengthSeconds: 600, published: now - 3600, authorId: 'a' },
		{ type: 'video', lengthSeconds: 600, published: now - 3 * 86400, authorId: 'b' },
		{ type: 'shortVideo', lengthSeconds: 30, published: now - 60, authorId: 'c' },
		{ type: 'stream', lengthSeconds: 0, published: now - 10, liveNow: true, authorId: 'd' }
	];
	assert.equal(filterFeed(items, 'all', now).length, 4);
	assert.deepEqual(
		filterFeed(items, 'today', now).map((i) => i.authorId),
		['a', 'c', 'd']
	);
	assert.deepEqual(
		filterFeed(items, 'live', now).map((i) => i.authorId),
		['d']
	);
	assert.deepEqual(
		filterFeed(items, 'videos', now).map((i) => i.authorId),
		['a', 'b', 'd']
	);
	assert.deepEqual([...channelsWithNewVideos(items, now)].sort(), ['a', 'c', 'd']);
});

test('an upload the owner has already looked at no longer rings its channel', () => {
	const now = 1_000_000;
	const items = [
		{ authorId: 'a', published: now - 3600 },
		{ authorId: 'b', published: now - 7200 }
	];
	assert.deepEqual([...channelsWithNewVideos(items, now, { a: now - 1800 })], ['b']);
	assert.deepEqual([...channelsWithNewVideos(items, now, { a: now - 7200 })].sort(), ['a', 'b']);
	// Opening the page later than the upload clears it, a newer upload brings it back.
	assert.deepEqual([...channelsWithNewVideos(items, now, { a: now, b: now })], []);
	assert.deepEqual(
		[
			...channelsWithNewVideos([...items, { authorId: 'a', published: now + 10 }], now + 20, {
				a: now,
				b: now
			})
		],
		['a']
	);
});

test('channels with something new come first and keep their order', () => {
	const channels = [{ authorId: 'a' }, { authorId: 'b' }, { authorId: 'c' }, { authorId: 'd' }];
	assert.deepEqual(
		newFirst(channels, new Set(['c', 'b'])).map((c) => c.authorId),
		['b', 'c', 'a', 'd']
	);
});

test('a lone locked profile left behind by a sign-out still opens through the picker', () => {
	const kept = withTwo().profiles.slice(1);
	const left = { ...withTwo(), profiles: kept, pins: { [kept[0].id]: pin } };
	assert.ok(shouldShowPicker({ ...left, activeId: null }, false));
	assert.ok(!shouldShowPicker({ ...left, activeId: null }, true));
});
