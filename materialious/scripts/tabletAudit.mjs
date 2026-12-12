// Layout audit for the tablet (and every other width) on the mocks of newuiShots.mjs: no network.
// For each interface, engine and viewport it loads the main pages and measures
//   - horizontal overflow of the document,
//   - touch targets smaller than 44 px (touch viewports only),
//   - boxes cut off by the right edge of the window,
//   - on the watch page: whether the related list sits beside the player (landscape) or becomes a
//     grid of columns below it (portrait), and the width of its cards,
//   - controls that exist only while hovering (opacity 0 until :hover) on a device without hover.
//
//   node scripts/tabletAudit.mjs --base http://127.0.0.1:5297 [--out /tmp/audit] [--engines chromium,webkit]
//        [--envs phone,ipadP,ipadL,d1280,d1920] [--ui classic,new] [--shots] [--json file]
import { mkdirSync, writeFileSync } from 'node:fs';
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
const base = args.base ?? 'http://127.0.0.1:5297';
const out = path.resolve(args.out ?? '/tmp/audit');
const T = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ENVS = {
	phone: { w: 390, h: 844, touch: true, device: 'Pixel 7' },
	ipadP: { w: 834, h: 1194, touch: true, device: 'iPad Pro 11' },
	ipadL: { w: 1194, h: 834, touch: true, device: 'iPad Pro 11' },
	// An iPad in its default desktop-class mode (Safari, and Chrome for iOS) sends a Macintosh user agent.
	ipadPMac: { w: 834, h: 1194, touch: true, device: 'iPad Pro 11', mac: true },
	ipadLMac: { w: 1194, h: 834, touch: true, device: 'iPad Pro 11', mac: true },
	d1280: { w: 1280, h: 800, touch: false },
	d1920: { w: 1920, h: 1080, touch: false }
};
const PAGES = {
	feed: '/subscriptions',
	search: '/search/risotto',
	channel: '/channel/UC_anna',
	watch: '/watch/vid00000000',
	shorts: '/shorts?v=vid00000100'
};

const MEASURE = `(function () {
	var touch = matchMedia('(pointer: coarse)').matches;
	// A control with pointer-events: none is not a target: the touch goes to what is under it
	// (a card's author name, whose tap opens the card's own video).
	var visible = function (e) {
		var b = e.getBoundingClientRect();
		var s = getComputedStyle(e);
		return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0' && s.pointerEvents !== 'none';
	};
	var label = function (e) {
		return (e.getAttribute('aria-label') || e.title || e.textContent || e.getAttribute('placeholder') || e.getAttribute('href') || e.tagName)
			.trim().replace(/\\s+/g, ' ').slice(0, 32);
	};
	var inClosed = function (e) { return !!e.closest('dialog:not([open]):not(.active), [inert], .hide:not(.show), [hidden]'); };
	var targets = [];
	var detail = [];
	var clipped = [];
	document.querySelectorAll('a[href], button, input:not([type=hidden]), select, summary, [role=button], [role=tab], [role=menuitem], [role=switch], [role=checkbox], [role=option], [role=combobox]').forEach(function (e) {
		if (!visible(e) || inClosed(e)) return;
		var b = e.getBoundingClientRect();
		// A stretched link (an absolutely positioned ::after over its card) takes the card's whole box.
		var after = getComputedStyle(e, '::after');
		if (e.tagName === 'A' && after.position === 'absolute' && after.content !== 'none' && after.content !== 'normal' && e.offsetParent && e.offsetParent !== document.body) {
			var card = e.offsetParent.getBoundingClientRect();
			if (card.width >= b.width && card.height >= b.height) b = card;
		}
		if (b.bottom < 0 || b.top > document.documentElement.scrollHeight) return;
		if (b.width < 44 - 0.5 || b.height < 44 - 0.5) {
			targets.push(label(e) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height));
			detail.push(e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') + ' [' + label(e) + '] ' + Math.round(b.width) + 'x' + Math.round(b.height));
		}
		if (b.right > innerWidth + 1 && b.left < innerWidth) clipped.push(label(e) + ' right=' + Math.round(b.right));
	});
	var hoverOnly = [];
	if (!matchMedia('(hover: hover)').matches) {
		document.querySelectorAll('button, a[href], [role=button]').forEach(function (e) {
			var s = getComputedStyle(e);
			var b = e.getBoundingClientRect();
			if (s.opacity === '0' && b.width > 0 && !inClosed(e) && getComputedStyle(e.parentElement).opacity !== '0') hoverOnly.push(label(e));
		});
	}
	var dupe = {};
	targets.forEach(function (t) { var k = t.replace(/ \\d+x\\d+$/, ''); dupe[k] = (dupe[k] || 0) + 1; });
	return {
		touch: touch,
		inner: innerWidth,
		scrollWidth: document.documentElement.scrollWidth,
		overflowX: document.documentElement.scrollWidth > innerWidth + 1,
		smallTargets: targets.length,
		smallDetail: detail.slice(0, 40),
		smallTargetKinds: Object.keys(dupe).slice(0, 12).map(function (k) { return k + ' x' + dupe[k]; }),
		clipped: clipped.slice(0, 6),
		hoverOnly: hoverOnly.slice(0, 6)
	};
})()`;

// Watch page: where the related list sits relative to the player.
const WATCH_LAYOUT = `(function () {
	var rect = function (e) { var b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top + scrollY), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right) }; };
	var player = document.querySelector('#player-container') || document.querySelector('.video-wrap') || document.querySelector('video');
	var cards = Array.prototype.slice.call(document.querySelectorAll('a[href*="/watch/vid"]')).filter(function (a) {
		var b = a.getBoundingClientRect();
		return b.width > 60 && b.height > 30 && !a.closest('#player-container');
	});
	cards = cards.filter(function (a) {
		var s = getComputedStyle(a);
		return !a.closest('[data-slot=sidebar], dialog, [inert], .hide, [role=dialog]') && s.visibility !== 'hidden' && a.getBoundingClientRect().top > (player ? player.getBoundingClientRect().top - 2 : 0) - 2000 && a.offsetParent !== null;
	});
	var p = player ? rect(player) : null;
	var first = cards[0] ? rect(cards[0]) : null;
	var lefts = {};
	cards.slice(0, 8).forEach(function (c) { lefts[Math.round(c.getBoundingClientRect().left / 8)] = 1; });
	var comments = Array.prototype.slice.call(document.querySelectorAll('summary, button, h2, [data-slot]')).filter(function (e) { return /comments/i.test(e.textContent || '') && (e.textContent || '').length < 40; })[0];
	return {
		player: p,
		firstRelated: first,
		sideBySide: !!(p && first && first.x >= p.r - 4 && first.y < p.y + p.h),
		relatedColumns: Object.keys(lefts).length,
		relatedBeforeComments: !!(comments && first && first.y < comments.getBoundingClientRect().top + scrollY),
		firstRelatedFromTop: first ? first.y : null
	};
})()`;

async function launch(engineName) {
	const engine = engineName === 'webkit' ? webkit : chromium;
	const executablePath =
		engineName === 'chromium' ? process.env.PLAYWRIGHT_CHROMIUM : process.env.PLAYWRIGHT_WEBKIT;
	return engine.launch(executablePath ? { executablePath } : {});
}

async function audit(browser, engineName, envName, ui) {
	const env = ENVS[envName];
	const results = {};
	const context = await browser.newContext({
		...(env.device
			? devices[engineName === 'webkit' && env.device === 'Pixel 7' ? 'iPhone 14' : env.device]
			: {}),
		...(env.mac
			? { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15' }
			: {}),
		viewport: { width: env.w, height: env.h },
		hasTouch: env.touch,
		locale: 'en-US'
	});
	const entries = storageFor();
	entries.newInterface = serialize(ui === 'new');
	await context.addInitScript((data) => {
		for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
		sessionStorage.setItem('picked', '1');
	}, entries);
	for (const [name, url] of Object.entries(PAGES)) {
		const page = await context.newPage();
		if (engineName === 'webkit')
			await page.addInitScript(() => {
				delete window.MediaSource;
				delete window.ManagedMediaSource;
				delete window.WebKitMediaSource;
			});
		await mockApi(page, new Set());
		await mockBackend(page, {});
		await page.goto(`${base}${url}`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, name === 'watch' ? 2600 : 1200);
		const measured = await page.evaluate(MEASURE);
		if (name === 'watch') {
			Object.assign(measured, { layout: await page.evaluate(WATCH_LAYOUT) });
			const box = await page.locator('#player-container, video').first().boundingBox();
			if (box) {
				await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
				await page.mouse.move(box.x + box.width / 2 + 4, box.y + box.height / 2 + 4);
				await T(500);
				measured.controls = await page.evaluate(() => {
					const player = document.querySelector('#player-container') ?? document.querySelector('video')?.parentElement;
					const right = player.getBoundingClientRect().right;
					const buttons = [...document.querySelectorAll('#player-controls button')].filter((b) => b.getBoundingClientRect().width > 0);
					const out = buttons.filter((b) => b.getBoundingClientRect().right > right + 1 || b.getBoundingClientRect().right > innerWidth + 1);
					return {
						count: buttons.length,
						clipped: out.map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 24)),
						isMobile: /Mobi|Android|iPad|iPhone/i.test(navigator.userAgent)
					};
				});
			}
		}
		results[name] = measured;
		if (args.shots !== undefined) {
			mkdirSync(out, { recursive: true });
			await page.screenshot({ path: path.join(out, `${engineName}-${envName}-${ui}-${name}.png`) });
			if (name === 'watch')
				await page.screenshot({
					path: path.join(out, `${engineName}-${envName}-${ui}-${name}-full.png`),
					fullPage: true
				});
		}
		await page.close();
	}
	await context.close();
	return results;
}

async function main() {
	const engines = (args.engines ?? 'chromium').split(',');
	const envs = (args.envs ?? Object.keys(ENVS).join(',')).split(',');
	const uis = (args.ui ?? 'classic,new').split(',');
	const all = [];
	for (const engineName of engines) {
		const browser = await launch(engineName);
		for (const envName of envs) {
			if (engineName === 'webkit' && !envName.startsWith('ipad')) continue;
			for (const ui of uis) {
				const r = await audit(browser, engineName, envName, ui);
				all.push({ engine: engineName, env: envName, ui, pages: r });
				const w = r.watch;
				console.log(
					`${engineName} ${envName} ${ui}: overflow ${Object.entries(r).filter(([, v]) => v.overflowX).map(([k]) => k).join(',') || 'none'}; small targets ` +
						Object.entries(r).map(([k, v]) => `${k}=${v.smallTargets}`).join(' ') +
						`; watch ${w.layout.sideBySide ? 'side-by-side' : `stacked (${w.layout.relatedColumns} col, related ${w.layout.relatedBeforeComments ? 'before' : 'after'} comments, at ${w.layout.firstRelatedFromTop}px)`}` +
						(w.clipped.length ? `; clipped ${w.clipped.join(' | ')}` : '') +
						(w.controls?.clipped.length ? `; PLAYER CONTROLS CUT OFF: ${w.controls.clipped.join(', ')}` : '') +
						(Object.values(r).some((v) => v.hoverOnly.length) ? '; hover-only ' + Object.values(r).flatMap((v) => v.hoverOnly).slice(0, 4).join(' | ') : '')
				);
			}
		}
		await browser.close();
	}
	if (args.json) writeFileSync(args.json, JSON.stringify(all, null, 2));
}

await main();
