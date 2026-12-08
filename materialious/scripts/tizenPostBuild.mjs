// Finishing steps for `npm run build:tizen`, run once the site is in build-tizen/
// (scripts/tizenBundle.mjs): the scripts at Chromium 69, the page made right for
// file:// — its assets relative to it, loading its helpers first — and the
// route files the Tizen build set aside put back, so the checkout is left as it
// was found whether this step succeeds or not.
import { readFileSync, writeFileSync } from 'node:fs';

import { beaconEnabled, beaconScript, beaconUrl } from './tizenBeacon.mjs';

import { bundleClassic, classicDocument } from './tizenClassic.mjs';
import { lowerSite, relativeDocument } from './tizenBundle.mjs';
import { restoreRouteFiles } from './tizenRoutes.mjs';

const site = new URL('../build-tizen/', import.meta.url).pathname;
const routeFiles = {
	routes: new URL('../src/routes/', import.meta.url).pathname,
	saved: new URL('../node_modules/.materialious-tizen-routes/', import.meta.url).pathname
};

try {
	// ES modules do not load from file:// at Chromium 69: one classic script instead.
	const classic = await bundleClassic(site);

	const { scripts, stylesheets } = await lowerSite(site);

	const index = `${site}index.html`;
	const page = classicDocument(
		relativeDocument(readFileSync(index, 'utf8')),
		`./_app/${classic.script}`,
		classic.env
	);
	// The diagnostics beacon loads before everything else, so it also reports a
	// bundle that does not parse. Only a build made with TIZEN_DEBUG_BEACON=1 has it.
	const beacon = beaconEnabled(process.env);
	if (beacon)
		writeFileSync(
			`${site}beacon.js`,
			beaconScript(beaconUrl(process.env), `${new Date().toISOString()}`)
		);
	writeFileSync(
		index,
		page.replace(
			/(<head[^>]*>)/,
			`$1${beacon ? '\n\t\t<script src="./beacon.js"></script>' : ''}\n\t\t<script src="./babel-helpers.js"></script>`
		)
	);
	if (beacon) console.log(`Tizen build: diagnostics beacon to ${beaconUrl(process.env)}`);

	console.log(`Tizen build: ${scripts} script(s) and ${stylesheets} stylesheet(s) at Chromium 69`);
} finally {
	// The API tree and the server layout are server-only, not Tizen output.
	restoreRouteFiles(routeFiles);
}
