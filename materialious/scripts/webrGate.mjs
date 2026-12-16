// The player chunk is held back until the watch chrome is up; its area must keep its size meanwhile
// (no layout shift when the player arrives). Throttles the network, samples the page while the
// player chunk is pending and after it arrives.
//
//   npx vite build && node scripts/webrGate.mjs [--build build]
import { args, T, launch, open, print } from './webrHarness.mjs';
import { serveBuild } from './webrStatic.mjs';

const { base, close } = await serveBuild(args.build ?? 'build', 5613);
const browser = await launch();
const { page, context } = await open(browser, 'phone');
const client = await context.newCDPSession(page);
await client.send('Network.enable');
await client.send('Network.emulateNetworkConditions', {
	offline: false,
	latency: 150,
	downloadThroughput: (1638.4 * 1024) / 8,
	uploadThroughput: (750 * 1024) / 8
});
await page.addInitScript(() => {
	window.__shift = 0;
	new PerformanceObserver((list) => {
		for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shift += e.value;
	}).observe({ type: 'layout-shift', buffered: true });
});
await page.goto(`${base}/watch/vid00000000`, { waitUntil: 'commit' });
const samples = [];
for (let t = 0; t < 16; t++) {
	await T(1000);
	samples.push(
		await page.evaluate(() => {
			const player = document.querySelector('[data-newui-player] .player');
			const h1 = document.querySelector('h1');
			return {
				player: player
					? `${Math.round(player.getBoundingClientRect().height)} children=${player.children.length} empty=${player.matches(':not(:has(*))')}`
					: null,
				h1Top: h1 ? Math.round(h1.getBoundingClientRect().top) : null,
				shift: Math.round(window.__shift * 1000) / 1000
			};
		})
	);
	if (t === 6) await page.screenshot({ path: '/tmp/r5/gate-pending.png' });
}
await page.screenshot({ path: '/tmp/r5/gate-after.png' });
print(samples.map((s, i) => `${i + 1}s ${JSON.stringify(s)}`));
await browser.close();
close();
