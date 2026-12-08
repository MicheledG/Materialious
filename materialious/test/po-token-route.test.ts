import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { PO_TOKEN_ROUTE } from '../src/lib/web/youtube/poTokenRoute.ts';

// `/api/poToken/` — with the trailing slash — is not the route SvelteKit built
// (`src/routes/api/poToken/+server.ts`): it answers a 308 redirect to
// `/api/poToken`, and a `POST` cannot follow one.
const SRC = new URL('../src/', import.meta.url).pathname;

function* sources(directory: string): Generator<string> {
	for (const entry of readdirSync(directory)) {
		const path = join(directory, entry);
		if (statSync(path).isDirectory()) yield* sources(path);
		else if (/\.(ts|svelte)$/.test(entry)) yield path;
	}
}

test('the PoToken route is named without a trailing slash', () => {
	assert.equal(PO_TOKEN_ROUTE, '/api/poToken');
});

test('no source asks for the PoToken route with a trailing slash', () => {
	const offenders: string[] = [];
	for (const path of sources(SRC)) {
		// A request address, not the prose of a comment.
		const source = readFileSync(path, 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
		if (/\/api\/poToken\//.test(source)) offenders.push(path);
	}
	assert.deepEqual(offenders, []);
});
