// Targets and fit of the new interface on the mocks, desktop and phone: every visible control
// smaller than 44 px (either side), and at 200 % text the document's horizontal overflow plus
// boxes that cut their text (a clipped box with no ellipsis) or reach past the window.
//
//   npx vite build && node scripts/webrTargets.mjs [--envs d1440,phone] [--scales 1,2]
//        [--pages home,watch] [--detail 1] [--shots 1] [--build build]
// Scale 2 sets the root font size to 200 % (media queries keep their size, as on a phone). Scale
// 0.5 halves the window instead, which is what a desktop browser's 200 % default font size does
// to rem media queries.
import { args, T, launch, open, print, waitPage } from './webrHarness.mjs';
import { serveBuild } from './webrStatic.mjs';

const { base, close } = await serveBuild(args.build ?? 'build', 5614);
const PAGES = {
	home: '/',
	watch: '/watch/vid00000000',
	search: '/search/risotto',
	subscriptions: '/subscriptions',
	library: '/library',
	settings: '/settings',
	channel: '/channel/UC_anna'
};
const only = (args.pages ?? Object.keys(PAGES).join(',')).split(',');
const envs = (args.envs ?? 'd1440,phone').split(',');
const scales = (args.scales ?? '1,2').split(',').map(Number);

const MEASURE = () => {
	const visible = (el) => {
		const r = el.getBoundingClientRect();
		const s = getComputedStyle(el);
		return (
			r.width > 0 &&
			r.height > 0 &&
			s.visibility !== 'hidden' &&
			s.pointerEvents !== 'none' &&
			s.opacity !== '0' &&
			!el.closest('[inert],[aria-hidden="true"],.sr-only')
		);
	};
	const label = (el) =>
		`${el.tagName.toLowerCase()}[${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24)}]`;
	const small = [];
	const sel =
		'button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=slider]';
	for (const el of document.querySelectorAll(sel)) {
		if (!visible(el)) continue;
		const r = el.getBoundingClientRect();
		if (Math.min(r.width, r.height) >= 43.5) continue;
		// A switch draws 32x18 and takes its hit area from an ::after box (56x46).
		if (el.matches('[data-slot=switch]')) continue;
		// A stretched link that covers its card is the card, not a small target.
		const card = el.closest('article,[data-slot=card]');
		if (card && el.tagName === 'A') {
			const c = card.getBoundingClientRect();
			if (r.width * r.height > c.width * c.height * 0.6) continue;
		}
		small.push(`${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
	}
	const clipped = [];
	for (const el of document.querySelectorAll('body *')) {
		if (!visible(el) || el.children.length > 0) continue;
		const s = getComputedStyle(el);
		const text = (el.textContent || '').trim();
		if (!text || el.closest('video')) continue;
		const cutX = el.scrollWidth > el.clientWidth + 1 && ['hidden', 'clip'].includes(s.overflowX);
		const cutY =
			el.scrollHeight > el.clientHeight + 1 &&
			['hidden', 'clip'].includes(s.overflowY) &&
			s.webkitLineClamp === 'none';
		if ((cutX && s.textOverflow !== 'ellipsis') || cutY)
			clipped.push(`${el.tagName.toLowerCase()}[${text.slice(0, 28)}] ${cutX ? 'x' : 'y'}`);
	}
	const beyond = [];
	for (const el of document.querySelectorAll('body *')) {
		if (!visible(el) || el.closest('video,[data-slot=player],.player')) continue;
		const r = el.getBoundingClientRect();
		if (r.right > innerWidth + 1 && !el.closest('[class*="overflow-x"],[class*="scroll"]'))
			beyond.push(`${label(el)} right=${Math.round(r.right)}`);
	}
	return {
		overflowX: document.documentElement.scrollWidth - innerWidth,
		small,
		clipped,
		beyond
	};
};

const browser = await launch();
for (const envName of envs) {
	for (const scale of scales) {
		const { page } = await open(browser, envName, { scale: scale === 0.5 ? 1 : scale });
		if (scale === 0.5) {
			await page.setViewportSize({
				width: Math.round(page.viewportSize().width / 2),
				height: Math.round(page.viewportSize().height / 2)
			});
		}
		for (const name of only) {
			await page.goto(`${base}${PAGES[name]}`, { waitUntil: 'domcontentloaded' });
			await waitPage(page, 3500);
			await T(1500);
			const result = await page.evaluate(MEASURE);
			const group = (list) => {
				const counts = {};
				for (const item of list) counts[item] = (counts[item] ?? 0) + 1;
				return counts;
			};
			print({
				env: envName,
				scale,
				page: name,
				overflowX: result.overflowX,
				small: result.small.length,
				clipped: result.clipped.length,
				beyond: result.beyond.length,
				...(args.detail
					? {
							smallList: group(result.small),
							clippedList: group(result.clipped),
							beyondList: group(result.beyond)
						}
					: {})
			});
			if (args.shots)
				await page.screenshot({ path: `/tmp/r5/targets-${envName}-${scale}-${name}.png` });
		}
	}
}
await browser.close();
close();
