// Draws the PWA icons from the artwork of the native app (the adaptive launcher
// icon: dark indigo gradient, neon cyan / magenta / yellow mark) so the installed
// web app and the Android app share one logo.
//
//   node scripts/pwaIcons.mjs
//
// Needs `playwright-core` (PLAYWRIGHT_CORE) and a chromium (PLAYWRIGHT_CHROMIUM or
// the playwright cache). The three PNGs it writes are committed; run it only when
// the artwork changes.
import { createRequire } from 'node:module';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? '/tmp/pw/node_modules/playwright-core');
const here = path.dirname(fileURLToPath(import.meta.url));
const staticDir = path.join(here, '..', 'static');

const MARK = `
<path fill="#FF2FD2" d="M46.003,41.315 L46.577,43.457 L46.577,43.457 L66.284,48.737 L51.858,63.164 L51.858,63.164 L54.574,73.303 L66.283,61.595 L77.991,49.886 L61.997,45.601 Z M47.903,48.407 L50.289,57.309 L50.531,58.214 L57.710,51.035 Z"/>
<path fill="#19F0FF" d="M38.580,73.303 L50.289,61.595 L61.997,49.886 L46.003,45.601 L30.009,41.315 L34.294,57.309 Z"/>
<circle fill="#FFF36B" cx="58.286" cy="36.876" r="2.179"/>`;
const GRADIENT = `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="108" y2="108"><stop offset="0" stop-color="#2A1480"/><stop offset="1" stop-color="#0D0530"/></linearGradient></defs>`;

// maskable: full bleed, the mark sits inside the 66 dp safe circle of the 108 dp canvas.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">${GRADIENT}<rect width="108" height="108" fill="url(#g)"/>${MARK}</svg>`;
// any: rounded tile, the mark enlarged a little to fill it.
const any = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72">${GRADIENT}<rect x="18" y="18" width="72" height="72" rx="16" fill="url(#g)"/><g transform="translate(54 54) scale(1.12) translate(-54 -54)">${MARK}</g></svg>`;

function findChromium() {
	if (process.env.PLAYWRIGHT_CHROMIUM) return process.env.PLAYWRIGHT_CHROMIUM;
	const cache = path.join(homedir(), '.cache', 'ms-playwright');
	const dirs = readdirSync(cache).filter((d) => d.startsWith('chromium-')).sort().reverse();
	for (const d of dirs) {
		const p = path.join(cache, d, 'chrome-linux64', 'chrome');
		if (existsSync(p)) return p;
		const q = path.join(cache, d, 'chrome-linux', 'chrome');
		if (existsSync(q)) return q;
	}
	return undefined;
}

const browser = await chromium.launch({ executablePath: findChromium() });
async function render(svg, size, file) {
	const page = await browser.newPage({ viewport: { width: size, height: size } });
	await page.setContent(
		`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`
	);
	writeFileSync(path.join(staticDir, file), await page.screenshot({ omitBackground: true }));
	await page.close();
}
await render(maskable, 512, 'icon512-maskable.png');
await render(any, 512, 'icon512-any.png');
await render(any, 192, 'icon192-any.png');
await browser.close();
