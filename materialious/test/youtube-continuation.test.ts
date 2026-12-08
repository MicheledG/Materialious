import assert from 'node:assert/strict';
import { test } from 'node:test';

import { collectItems, hasNextPage } from '../src/lib/api/youtubejs/continuation.ts';

// `getContinuation()` throws "There are no continuations." on a feed's last
// page, so a page may offer the next one only while the feed reports one.

test('a feed with no continuation offers no next page', () => {
	assert.equal(hasNextPage({ has_continuation: false }), false);
	assert.equal(hasNextPage({}), false);
	assert.equal(hasNextPage(undefined), false);
	assert.equal(hasNextPage(null), false);
});

test('a feed with a continuation offers a next page', () => {
	assert.equal(hasNextPage({ has_continuation: true }), true);
});

const accept = (node: unknown) =>
	(node as { kind?: string }).kind === 'playlist' ? (node as { id: string }).id : undefined;

test('items are found through a section list, an item section and a grid', () => {
	const tab = {
		contents: [
			{
				contents: [
					{
						contents: [
							{ kind: 'playlist', id: 'a' },
							{ kind: 'playlist', id: 'b' }
						]
					}
				]
			}
		]
	};
	assert.deepEqual(collectItems(tab, accept), ['a', 'b']);
});

test('items are found directly in a continuation action', () => {
	const action = { contents: { contents: [{ kind: 'playlist', id: 'c' }, { kind: 'other' }] } };
	assert.deepEqual(collectItems(action, accept), ['c']);
});

test('a tab with no list yields nothing', () => {
	assert.deepEqual(collectItems(undefined, accept), []);
	assert.deepEqual(collectItems({}, accept), []);
	assert.deepEqual(collectItems({ contents: [{ kind: 'other' }] }, accept), []);
});
