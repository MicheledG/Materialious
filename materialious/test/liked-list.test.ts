import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LIKED_TITLE, findLiked } from '../src/lib/likedList.ts';

test('the Liked list is found by its id or its title, in either language', () => {
	const lists = [
		{ playlistId: 'a', title: 'Trip' },
		{ playlistId: 'b', title: LIKED_TITLE }
	];
	assert.equal(findLiked(lists)?.playlistId, 'b');
	assert.equal(findLiked([{ playlistId: 'LL', title: 'x' }])?.playlistId, 'LL');
	assert.equal(findLiked([{ playlistId: 'c', title: 'Video piaciuti' }])?.playlistId, 'c');
	assert.equal(findLiked(lists.slice(0, 1)), undefined);
});

test('the exact title the native app writes wins over a translated one', () => {
	const lists = [
		{ playlistId: 'x', title: 'Video piaciuti' },
		{ playlistId: 'y', title: LIKED_TITLE }
	];
	assert.equal(findLiked(lists)?.playlistId, 'y');
});
