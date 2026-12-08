// The route files of `npm run build:tizen` (docs/FORK.md, "Tizen TV").
//
// The Tizen build opens from `file://`, so it is built with SvelteKit's hash
// router: the route is the part of the URL after `#`, because the pathname there
// is the widget's own file. SvelteKit 3's hash router refuses server-only files
// anywhere in the route tree (`+server.ts`, `+layout.server.ts`), and a static
// build has no server for them. So the Tizen build takes them out of src/routes/
// for as long as it runs — the API tree and the root server layout, which also
// holds page options a page cannot have under a hash router — and the next
// default build puts them back.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const SERVER_LAYOUT = '+layout.server.ts';

/** The route files under `routes` a hash build refuses; every one is server-only. */
export function serverFiles(routes) {
	return ['api', SERVER_LAYOUT]
		.map((entry) => join(routes, entry))
		.filter((path) => existsSync(path));
}

/**
 * Sets aside what a hash build cannot have, after `restoreRouteFiles` has put back
 * whatever an earlier one did: the API tree and the root server layout.
 */
export function setRouteFilesAside({ routes, saved }) {
	restoreRouteFiles({ routes, saved });

	const files = serverFiles(routes);
	if (files.length === 0) return;

	mkdirSync(saved, { recursive: true });
	for (const path of files) {
		const name = path === join(routes, SERVER_LAYOUT) ? 'layout' : 'api';
		cpSync(path, join(saved, name), { recursive: true });
		rmSync(path, { recursive: true, force: true });
	}
}

/**
 * Puts back everything a Tizen build set aside (`node_modules`, where SvelteKit
 * walks nothing), for the next build that can have it.
 */
export function restoreRouteFiles({ routes, saved }) {
	if (!existsSync(saved)) return;

	if (existsSync(join(saved, 'api')))
		cpSync(join(saved, 'api'), join(routes, 'api'), { recursive: true });
	if (existsSync(join(saved, 'layout'))) cpSync(join(saved, 'layout'), join(routes, SERVER_LAYOUT));

	rmSync(saved, { recursive: true, force: true });
}
