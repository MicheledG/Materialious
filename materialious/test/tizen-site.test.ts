// What `npm run build:tizen` asks of SvelteKit (scripts/tizenSite.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isTizenFile } from '../scripts/tizenBundle.mjs';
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

test('the Android Node.js bundle is not Tizen code', () => {
	// `npm run build` leaves the on-device bundle in static/, which the Tizen
	// build copies into its site: it is neither lowered nor shipped there.
	// Paths are relative to the site's root, as lowerSite's walk yields them.
	assert.equal(isTizenFile('nodejsAndroid/index.js'), false);
	assert.equal(isTizenFile('nodejsAndroid/package.json'), false);
	assert.equal(isTizenFile('/nodejsAndroid/package.json'), false);
	assert.equal(isTizenFile('nodejsAndroid'), false);

	assert.equal(isTizenFile('_app/immutable/entry/start.js'), true);
	assert.equal(isTizenFile('index.html'), true);
	assert.equal(isTizenFile('my-nodejsAndroid/x.js'), true);
});
