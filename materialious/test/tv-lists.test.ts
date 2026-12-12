// Which personal playlists are the account's Watch later and Liked lists (src/lib/tv/lists.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LIKED, WATCH_LATER } from '../src/lib/tv/lists.js';

test('Watch later is found by YouTube id or by its title in English or Italian', () => {
	assert.equal(WATCH_LATER('WL', 'anything'), true);
	assert.equal(WATCH_LATER('PL1', 'Watch later'), true);
	assert.equal(WATCH_LATER('PL1', ' Guarda più tardi '), true);
	assert.equal(WATCH_LATER('PL1', 'Guarda piu tardi'), true);
	assert.equal(WATCH_LATER('PL1', 'Cooking'), false);
	assert.equal(WATCH_LATER('PL1', 'Watch later, my picks'), false);
});

test('Liked is found by YouTube id or by its title in English or Italian', () => {
	assert.equal(LIKED('LL', 'anything'), true);
	assert.equal(LIKED('PL1', 'Liked videos'), true);
	assert.equal(LIKED('PL1', 'Video piaciuti'), true);
	assert.equal(LIKED('PL1', 'Mi piace'), true);
	assert.equal(LIKED('PL1', 'Music for work'), false);
});
