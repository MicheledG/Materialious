// What `npm run build:tizen` asks of SvelteKit (scripts/tizenSite.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { tizenPaths, tizenRouter } from '../scripts/tizenSite.mjs';

const DEFAULT = {};
const TIZEN = { MATERIALIOUS_TIZEN_BUILD: 'true' };

test('the Tizen build references its assets relative to the page', () => {
	assert.deepEqual(tizenPaths(TIZEN), { relative: true });
});

test('the Tizen build routes on the hash', () => {
	assert.deepEqual(tizenRouter(TIZEN), { type: 'hash' });
});

test('every other build keeps SvelteKit defaults', () => {
	assert.equal(tizenPaths(DEFAULT), undefined);
	assert.equal(tizenRouter(DEFAULT), undefined);
	assert.equal(tizenPaths({ MATERIALIOUS_TIZEN_BUILD: 'false' }), undefined);
	assert.equal(tizenRouter({ MATERIALIOUS_TIZEN_BUILD: '' }), undefined);
});
