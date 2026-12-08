// The Tizen build's route files (scripts/tizenRoutes.mjs), tried on a route tree
// made here.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { restoreRouteFiles, serverFiles, setRouteFilesAside } from '../scripts/tizenRoutes.mjs';

function routeTree() {
	const root = mkdtempSync(join(tmpdir(), 'tizen-routes-'));
	const routes = join(root, 'src/routes');
	mkdirSync(join(routes, 'api/user/playlists'), { recursive: true });
	mkdirSync(join(routes, 'api/config'), { recursive: true });
	mkdirSync(join(routes, 'watch/[slug]'), { recursive: true });

	writeFileSync(join(routes, '+layout.server.ts'), 'export const ssr = false;\n');
	writeFileSync(join(routes, 'api/config/+server.ts'), 'export const GET = () => {};\n');
	writeFileSync(join(routes, 'api/user/playlists/+server.ts'), 'export const GET = () => {};\n');
	writeFileSync(join(routes, 'watch/[slug]/+page.svelte'), '<p></p>\n');
	writeFileSync(join(routes, 'watch/[slug]/+page.ts'), 'export const load = () => ({});\n');

	return { root, routes, saved: join(root, 'node_modules/.materialious-tizen-routes') };
}

test('a Tizen build sets aside what a hash router refuses, and the next build brings it back', (t) => {
	const tree = routeTree();
	t.after(() => rmSync(tree.root, { recursive: true, force: true }));

	setRouteFilesAside(tree);

	// Neither of SvelteKit's two refusals is left in the route tree...
	assert.equal(existsSync(join(tree.routes, 'api')), false);
	assert.equal(existsSync(join(tree.routes, '+layout.server.ts')), false);
	// ...and both are set aside, out of the way of the route walk.
	assert.equal(existsSync(join(tree.saved, 'api/config/+server.ts')), true);
	assert.equal(existsSync(join(tree.saved, 'layout')), true);
	// A page route's folder is left as it was.
	assert.equal(existsSync(join(tree.routes, 'watch/[slug]/+page.ts')), true);

	restoreRouteFiles(tree);

	assert.equal(
		readFileSync(join(tree.routes, 'api/config/+server.ts'), 'utf8'),
		'export const GET = () => {};\n'
	);
	assert.equal(existsSync(join(tree.routes, 'api/user/playlists/+server.ts')), true);
	assert.equal(
		readFileSync(join(tree.routes, '+layout.server.ts'), 'utf8'),
		'export const ssr = false;\n'
	);
	assert.equal(existsSync(tree.saved), false);
});

test('restoring a tree no Tizen build touched changes nothing', (t) => {
	const tree = routeTree();
	t.after(() => rmSync(tree.root, { recursive: true, force: true }));

	restoreRouteFiles(tree);

	assert.equal(existsSync(join(tree.routes, 'api')), true);
	assert.equal(
		readFileSync(join(tree.routes, '+layout.server.ts'), 'utf8'),
		'export const ssr = false;\n'
	);
});

test('a second Tizen build finds nothing left to set aside, and keeps the first copy', (t) => {
	const tree = routeTree();
	t.after(() => rmSync(tree.root, { recursive: true, force: true }));

	setRouteFilesAside(tree);
	setRouteFilesAside(tree);

	assert.equal(serverFiles(tree.routes).length, 0);
	assert.equal(existsSync(join(tree.saved, 'api/config/+server.ts')), true);

	restoreRouteFiles(tree);

	assert.equal(existsSync(join(tree.routes, 'api/config/+server.ts')), true);
});
