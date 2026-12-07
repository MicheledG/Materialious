// The route files before Vite reads them (scripts/tizenRoutes.mjs), for either
// build:
//
//   node scripts/prepareRoutes.mjs            the default build: what a Tizen
//                                             build set aside comes back
//   node scripts/prepareRoutes.mjs --tizen    the Tizen build: what it cannot
//                                             have is set aside
import { existsSync } from 'node:fs';

import { restoreRouteFiles, serverFiles, setRouteFilesAside } from './tizenRoutes.mjs';

const routeFiles = {
	routes: new URL('../src/routes/', import.meta.url).pathname,
	saved: new URL('../node_modules/.materialious-tizen-routes/', import.meta.url).pathname
};

if (process.argv.includes('--tizen')) {
	setRouteFilesAside(routeFiles);
} else {
	// A checkout left as a Tizen build needs it, served its next default build.
	if (serverFiles(routeFiles.routes).length === 0 && !existsSync(routeFiles.saved)) {
		console.error(
			`No route files in ${routeFiles.routes} and none set aside: restore src/routes from git.`
		);
		process.exit(1);
	}
	restoreRouteFiles(routeFiles);
}
