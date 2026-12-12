// Rotating a tablet must resize the interface: load the watch page in portrait, resize the
// viewport to landscape, and assert the top bar, the main content and the player fill the new
// width. WebKit (the engine of every browser on an iPad, Chrome for iOS included) with the iPad
// Pro 11 descriptor, and Chromium with the same one; the classic and the new interface.
// Mocks only (scripts/newuiShots.mjs): no request leaves the machine.
//
//   node scripts/orientationCheck.mjs --base http://127.0.0.1:5197 [--out /tmp/orientation]
//                                     [--engines webkit,chromium] [--ui classic,new]
//
// Needs a running `vite dev` and `playwright-core` (PLAYWRIGHT_CORE, as for newuiShots.mjs) with
// the browsers installed.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { serialize } from '@macfja/serializer';
import { chromium, devices, mockApi, mockBackend, storageFor, waitPage, webkit } from './newuiShots.mjs';

const args = Object.fromEntries(
	process.argv
		.slice(2)
		.join(' ')
		.split('--')
		.filter(Boolean)
		.map((chunk) => {
			const [key, ...rest] = chunk.trim().split(/\s+/);
			return [key, rest.join(' ')];
		})
);
const base = args.base ?? 'http://127.0.0.1:5197';
const out = path.resolve(args.out ?? '/tmp/orientation');
const engines = (args.engines ?? 'webkit,chromium').split(',');
const uis = (args.ui ?? 'classic,new').split(',');
const T = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PORTRAIT = { width: 834, height: 1194 };
const LANDSCAPE = { width: 1194, height: 834 };

let failures = 0;
function check(name, ok, detail = '') {
	if (!ok) failures++;
	console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

// Every box that has to follow the window: the top bar, the page's own column and the player.
const MEASURE = `(function () {
	function box(selector) {
		var e = document.querySelector(selector);
		if (!e) return null;
		var b = e.getBoundingClientRect();
		return { left: Math.round(b.left), right: Math.round(b.right), width: Math.round(b.width) };
	}
	var reach = 0;
	document.querySelectorAll('#main-content *').forEach(function (e) {
		var b = e.getBoundingClientRect();
		if (b.width > 150 && b.height > 20 && b.left < window.innerWidth) reach = Math.max(reach, Math.round(b.right));
	});
	var player = box('#player-container') || box('.video-wrap video') || box('video');
	return {
		inner: window.innerWidth,
		visual: window.visualViewport ? Math.round(window.visualViewport.width) : null,
		client: document.documentElement.clientWidth,
		scrollWidth: document.documentElement.scrollWidth,
		top: box('#top-content') || box('header'),
		main: box('main'),
		player: player,
		reach: reach
	};
})()`;

async function run(engineName, ui) {
	const engine = engineName === 'webkit' ? webkit : chromium;
	const browser = await engine.launch(
		engineName === 'chromium' && process.env.PLAYWRIGHT_CHROMIUM
			? { executablePath: process.env.PLAYWRIGHT_CHROMIUM }
			: {}
	);
	const context = await browser.newContext({
		...devices['iPad Pro 11'],
		viewport: PORTRAIT,
		locale: 'en-US'
	});
	const entries = storageFor();
	entries.newInterface = serialize(ui === 'new');
	await context.addInitScript((data) => {
		for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
		sessionStorage.setItem('picked', '1');
	}, entries);
	const page = await context.newPage();
	// The headless WebKit build here has no media pipeline: a Media Source crashes its tab. The page
	// lays out the same with the player showing its error card.
	if (engineName === 'webkit')
		await page.addInitScript(() => {
			delete window.MediaSource;
			delete window.ManagedMediaSource;
			delete window.WebKitMediaSource;
		});
	const problems = [];
	page.on('pageerror', (error) => problems.push(error.message));
	await mockApi(page, new Set());
	await mockBackend(page, {});
	await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 300);
	await page.goto(`${base}/watch/vid00000000`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 2500);

	const label = `${engineName}-${ui}`;
	const portrait = await page.evaluate(MEASURE);
	await page.screenshot({ path: path.join(out, `${label}-1-portrait.png`) });

	await page.setViewportSize(LANDSCAPE);
	await T(900);
	const landscape = await page.evaluate(MEASURE);
	await page.screenshot({ path: path.join(out, `${label}-2-landscape.png`) });

	console.log(`${label}: portrait ${JSON.stringify(portrait)}`);
	console.log(`${label}: landscape ${JSON.stringify(landscape)}`);
	check(`${label}: the window reports the landscape width`, landscape.inner === LANDSCAPE.width, `${landscape.inner}`);
	check(`${label}: the document is not wider than the window`, landscape.scrollWidth <= LANDSCAPE.width, `${landscape.scrollWidth}`);
	if (landscape.top)
		check(`${label}: the top bar spans the new width`, landscape.top.right >= LANDSCAPE.width - 4, JSON.stringify(landscape.top));
	if (landscape.main)
		check(`${label}: the main content reaches the right edge`, landscape.main.right >= LANDSCAPE.width - 40, JSON.stringify(landscape.main));
	check(`${label}: some content reaches the right edge`, landscape.reach >= LANDSCAPE.width - 40, `${landscape.reach}`);
	check(`${label}: the player takes over half of the content width`, !!landscape.player && !!landscape.main && landscape.player.width > landscape.main.width * 0.6, `${landscape.player?.width} of ${landscape.main?.width}`);
	check(`${label}: the player stays inside the window`, !!landscape.player && landscape.player.right <= LANDSCAPE.width, JSON.stringify(landscape.player));

	// And back: portrait again.
	await page.setViewportSize(PORTRAIT);
	await T(900);
	const back = await page.evaluate(MEASURE);
	check(`${label}: back in portrait the document fits again`, back.scrollWidth <= PORTRAIT.width && back.inner === PORTRAIT.width, JSON.stringify(back));
	if (problems.length) console.log(`  page errors: ${[...new Set(problems)].slice(0, 3).join(' | ')}`);
	await browser.close();
}

mkdirSync(out, { recursive: true });
for (const engineName of engines) for (const ui of uis) await run(engineName, ui);
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
