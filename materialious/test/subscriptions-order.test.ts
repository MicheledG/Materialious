// The subscribed channel order as the clients call it (docs/subscriptions-order.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emptyProfile, setPriority } from '../src/lib/feed/engine/profile.ts';
import { channelOrders, orderSubscribed } from '../src/lib/newui/subscriptionChannels.ts';

const NOW = Date.UTC(2026, 11, 10, 12);
const sec = (hoursAgo: number) => Math.floor(NOW / 1000) - hoursAgo * 3600;
const channels = [
	{ author: 'Bravo', authorId: 'b' },
	{ author: 'alpha', authorId: 'a' },
	{ author: 'Charlie', authorId: 'c' }
];
const ids = (list: { authorId: string }[]) => list.map((c) => c.authorId).join('');

test('the three orders are the ones offered', () =>
	assert.deepEqual([...channelOrders], ['relevant', 'new', 'name']));

test('A-Z ignores case', () =>
	assert.equal(ids(orderSubscribed(channels, 'name', emptyProfile(), {}, {}, NOW)), 'abc'));

test('cold start is New activity: the unseen channel first, never alphabetic', () => {
	const latest = { c: sec(3), b: sec(30) };
	const out = orderSubscribed(channels, 'relevant', emptyProfile(), latest, {}, NOW);
	assert.equal(ids(out), 'cba');
	assert.equal(ids(orderSubscribed(channels, 'new', emptyProfile(), latest, {}, NOW)), 'cba');
});

test('a channel whose page was opened after its upload is no longer unseen', () => {
	const latest = { c: sec(3), b: sec(30) };
	const out = orderSubscribed(channels, 'new', emptyProfile(), latest, { c: sec(1) }, NOW);
	assert.equal(ids(out), 'bca');
});

test('priority more outranks everything, never goes last', () => {
	let p = setPriority(emptyProfile(), 'a', 'never', NOW);
	p = setPriority(p, 'c', 'more', NOW);
	assert.equal(
		ids(orderSubscribed(channels, 'relevant', p, { a: sec(1), b: sec(2) }, {}, NOW)),
		'cba'
	);
});
