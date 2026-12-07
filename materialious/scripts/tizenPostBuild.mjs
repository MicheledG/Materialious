// Finishing steps for `npm run build:tizen`, run once the site is in build-tizen/
// (scripts/tizenBundle.mjs): the scripts at Chromium 69, and the page made right
// for file:// — its assets relative to it, loading its helpers first.
import { readFileSync, writeFileSync } from 'node:fs';

import { lowerSite, relativeDocument } from './tizenBundle.mjs';

const site = new URL('../build-tizen/', import.meta.url).pathname;
const { scripts, stylesheets } = await lowerSite(site);

const index = `${site}index.html`;
const page = relativeDocument(readFileSync(index, 'utf8'));
writeFileSync(
	index,
	page.replace(/(<head[^>]*>)/, '$1\n\t\t<script src="./babel-helpers.js"></script>')
);

console.log(`Tizen build: ${scripts} script(s) and ${stylesheets} stylesheet(s) at Chromium 69`);
