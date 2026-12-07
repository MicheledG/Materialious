// Finishing steps for `npm run build:tizen`, run once the site is in build-tizen/.
// See scripts/tizenBundle.mjs.
import { lowerSite } from './tizenBundle.mjs';

const site = new URL('../build-tizen/', import.meta.url).pathname;
const { scripts, stylesheets } = await lowerSite(site);

console.log(`Tizen build: ${scripts} script(s) and ${stylesheets} stylesheet(s) at Chromium 69`);
