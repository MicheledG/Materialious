// Time to first frame of one live video on a running dev server, stage by stage
// (the `[Startup]` marks of src/lib/startupTiming.ts). One run is one live
// video load: YouTube rate limits a household address, so do not loop it.
//
//   node scripts/liveStartup.mjs --base http://127.0.0.1:5808 --video jNQXAC9IVRw [--out /tmp/web4/live.png]
//
// Uses a private browser profile (the dev server's own origin), so no account
// or synced setting is touched.
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { readdirSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { serialize } = await import('@macfja/serializer');
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? '/tmp/pw/node_modules/playwright-core');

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
const base = args.base ?? 'http://127.0.0.1:5808';
const video = args.video ?? 'jNQXAC9IVRw';

const executablePath =
	process.env.PLAYWRIGHT_CHROMIUM ??
	path.join(
		homedir(),
		'.cache/ms-playwright',
		readdirSync(path.join(homedir(), '.cache/ms-playwright'))
			.filter((n) => n.startsWith('chromium-'))
			.sort()
			.at(-1),
		'chrome-linux64/chrome'
	);
const browser = await chromium.launch({ executablePath, args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.addInitScript((entries) => {
	for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
	sessionStorage.setItem('picked', '1');
}, {
	backendInUse: serialize('yt'),
	newInterface: serialize(true),
	youTubeJsAlways: serialize(true)
});
const page = await context.newPage();
page.on('console', (message) => {
	const text = message.text();
	if (/\[Startup\]|\[Plain\]|\[Player\]/.test(text)) console.log('  ', text.slice(0, 200));
});
await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
const began = Date.now();
await page.goto(`${base}/watch/${video}`, { waitUntil: 'domcontentloaded' });
const deadline = began + 60_000;
let marks = [];
while (Date.now() < deadline) {
	marks = await page.evaluate((id) => window.__startup?.[id] ?? [], video).catch(() => marks);
	if (marks.some((mark) => mark.stage === 'first-frame')) break;
	await new Promise((resolve) => setTimeout(resolve, 250));
}
console.log(JSON.stringify(marks));
const state = await page
	.evaluate(() => {
	const element = document.querySelector('video');
	return element
		? { readyState: element.readyState, time: element.currentTime, error: element.error?.code ?? null }
		: null;
})
	.catch(() => null);
console.log('video', JSON.stringify(state));
if (args.out) await page.screenshot({ path: args.out });
await browser.close();
