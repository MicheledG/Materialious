// A test needs no build to read the route files `npm run build:tizen` sets aside
// (scripts/tizenRoutes.mjs): in a checkout left as that build needs it, there are
// none to check.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { serverFiles } from '../scripts/tizenRoutes.mjs';

test('the route files a hash build refuses are in src/routes/', () => {
	assert.deepEqual(serverFiles(new URL('../src/routes/', import.meta.url).pathname), [
		new URL('../src/routes/api', import.meta.url).pathname,
		new URL('../src/routes/+layout.server.ts', import.meta.url).pathname
	]);
});
