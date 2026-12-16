// Lab metrics of the production build on a mid phone, the way Lighthouse mobile sets it up: 412x823
// at 1.75 DPR, 4x CPU slowdown, 1.6 Mbit/s with 150 ms of latency. API calls are the mocks of
// newuiShots.mjs (they answer at once), so the numbers are the app's own cost: FCP, LCP, CLS,
// total blocking time (long tasks past 50 ms between FCP and 5 s after load) and the bytes of
// script and style fetched. Serves `build/` itself, gzipped, with the SPA fallback.
//
//   npx vite build && node scripts/webrPerf.mjs [--pages home,watch] [--runs 3] [--build build]
import { args, T, launch, open, print } from './webrHarness.mjs';
import { serveBuild } from './webrStatic.mjs';

const { base, close } = await serveBuild(args.build ?? 'build', 5612, { h2: args.h2 === '1' });

const MOCK = 'http://mock.invidious';
const now = Math.floor(Date.now() / 1000);
const feed = Array.from({ length: 60 }, (_, i) => ({
	type: 'video',
	videoId: `pf${String(i).padStart(9, '0')}`,
	title: `Performance video ${i} with a title that runs long enough to wrap`,
	author: `Channel ${i % 12}`,
	authorId: `UC_pf${i % 12}`,
	authorUrl: `/channel/UC_pf${i % 12}`,
	authorThumbnails: [],
	videoThumbnails: [
		{ quality: 'medium', url: `${MOCK}/vi/${i}/mqdefault.jpg`, width: 320, height: 180 }
	],
	lengthSeconds: 300,
	viewCount: 1000,
	viewCountText: '1K views',
	published: now - i * 3600,
	publishedText: `${i} hours ago`,
	description: '',
	descriptionHtml: '',
	liveNow: false,
	premium: false,
	isUpcoming: false
}));
const routes = {
	'auth/feed': (href) => ({ notifications: [], videos: href.includes('page=1') ? feed : [] }),
	'auth/subscriptions': Array.from({ length: 12 }, (_, i) => ({
		author: `Channel ${i}`,
		authorId: `UC_pf${i}`
	})),
	popular: feed.slice(0, 20)
};
const PAGES = {
	home: '/',
	subscriptions: '/subscriptions',
	watch: '/watch/vid00000000',
	search: '/search/risotto'
};
const only = (args.pages ?? 'home,watch').split(',');
const runs = Number(args.runs ?? 3);

const observe = () => {
	window.__perf = { lcp: 0, cls: 0, longtasks: [], fcp: 0, ttff: 0, title: 0 };
	// Time to first frame: the first moment a video has played past 0.1 s.
	// Time to title: the first moment the page has its heading text (the watch page's title).
	const heading = setInterval(() => {
		const h1 = document.querySelector('h1:not(.sr-only)');
		if (h1 && h1.textContent.trim().length > 3 && h1.getBoundingClientRect().height > 0) {
			window.__perf.title = performance.now();
			clearInterval(heading);
		}
	}, 50);
	const frame = setInterval(() => {
		const video = document.querySelector('video');
		if (video && video.currentTime > 0.1) {
			window.__perf.ttff = performance.now();
			clearInterval(frame);
		}
	}, 50);
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			window.__perf.lcp = entry.startTime;
			window.__perf.lcpEl = `${entry.element?.tagName ?? '?'} ${(entry.url || '').slice(-40)} ${(entry.element?.textContent || '').slice(0, 30)}`;
		}
	}).observe({ type: 'largest-contentful-paint', buffered: true });
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries())
			if (!entry.hadRecentInput) {
				window.__perf.cls += entry.value;
				(window.__perf.shifts ??= []).push(
					`${Math.round(entry.startTime)} ${entry.value.toFixed(3)} ${(entry.sources || [])
						.map(
							(s) =>
								s.node?.nodeName + '.' + (s.node?.className?.baseVal ?? s.node?.className ?? '')
						)
						.join(',')
						.slice(0, 120)}`
				);
			}
	}).observe({ type: 'layout-shift', buffered: true });
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries())
			window.__perf.longtasks.push([entry.startTime, entry.duration]);
	}).observe({ type: 'longtask', buffered: true });
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries())
			if (entry.name === 'first-contentful-paint') window.__perf.fcp = entry.startTime;
	}).observe({ type: 'paint', buffered: true });
};

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const browser = await launch();
for (const name of only) {
	const samples = [];
	for (let run = 0; run < runs; run++) {
		const { page, context, errors } = await open(browser, 'phone', { routes });
		await page.setViewportSize({ width: 412, height: 823 });
		await page.addInitScript(observe);
		if (run === 0) {
			page.on(
				'console',
				(message) =>
					message.type() === 'error' && console.error('console', message.text().slice(0, 200))
			);
			page.on('requestfailed', (request) =>
				console.error('failed', request.url().slice(0, 120), request.failure()?.errorText)
			);
			page.on(
				'response',
				(response) =>
					response.status() >= 400 && console.error(response.status(), response.url().slice(0, 120))
			);
		}
		const client = await context.newCDPSession(page);
		await client.send('Emulation.setCPUThrottlingRate', { rate: 4 });
		await client.send('Network.enable');
		await client.send('Network.emulateNetworkConditions', {
			offline: false,
			latency: 150,
			downloadThroughput: (1638.4 * 1024) / 8,
			uploadThroughput: (750 * 1024) / 8
		});
		await page.goto(`${base}${PAGES[name]}`, { waitUntil: 'load', timeout: 120000 });
		for (let waited = 0; waited < 25000; waited += 1000) {
			await T(1000);
			if (await page.evaluate(() => window.__perf.fcp > 0)) break;
		}
		await T(Number(args.settle ?? 5000));
		const m = await page.evaluate((origin) => {
			const { lcp, cls, longtasks, fcp, ttff, title } = window.__perf;
			const resources = performance
				.getEntriesByType('resource')
				.filter((r) => r.name.startsWith(origin));
			const bytes = (type) =>
				resources
					.filter((r) => r.name.match(type))
					.reduce((sum, r) => sum + (r.transferSize || 0), 0);
			const nav = performance.getEntriesByType('navigation')[0];
			return {
				fcp: Math.round(fcp),
				lcp: Math.round(lcp),
				title: Math.round(title),
				ttff: Math.round(ttff),
				cls: Math.round(cls * 1000) / 1000,
				tbt: Math.round(
					longtasks
						.filter(([start]) => start >= fcp)
						.reduce((sum, [, d]) => sum + Math.max(0, d - 50), 0)
				),
				load: Math.round(nav.loadEventEnd),
				jsKB: Math.round(bytes(/\.js(\?|$)/) / 1024),
				cssKB: Math.round(bytes(/\.css(\?|$)/) / 1024),
				requests: resources.length,
				...Object.fromEntries(
					Object.values(window.__startup ?? {})
						.flat()
						.map(({ stage, ms }) => [`s_${stage}`, ms])
				)
			};
		}, base);
		if (run === 0 && args.trace) {
			const timeline = await page.evaluate(() =>
				performance
					.getEntriesByType('resource')
					.filter((r) => r.name.includes('/_app/'))
					.map(
						(r) =>
							`${Math.round(r.startTime)}-${Math.round(r.responseEnd)} ${Math.round(r.transferSize / 1024)}KB ${r.name.split('/').pop()}`
					)
			);
			console.error('LCP element:', await page.evaluate(() => window.__perf.lcpEl));
			console.error('shifts:', await page.evaluate(() => window.__perf.shifts));
			console.error(timeline.join('\n'));
		}
		if (run === 0) await page.screenshot({ path: `/tmp/webr/shots/perf-${name}.png` });
		if (run === 0 && errors.length) console.error(name, errors.slice(0, 3));
		samples.push({ ...m, errors: errors.length });
		await context.close();
	}
	const keys = Object.keys(samples[0]);
	print({
		page: name,
		runs,
		median: Object.fromEntries(keys.map((k) => [k, median(samples.map((s) => s[k]))])),
		samples
	});
}
await browser.close();
close();
