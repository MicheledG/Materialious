// Mini player gestures on a phone: swipe down on the watch page docks the player, a short sideways
// swipe on the mini player snaps back, a long or fast one dismisses it.
//
//   node scripts/webrMini.mjs --base http://127.0.0.1:5621 --out /tmp/webr/shots
import { T, base, file, launch, open, print, waitPage } from './webrHarness.mjs';

const browser = await launch();
const { page, context, errors } = await open(browser, 'phone');
const cdp = await context.newCDPSession(page);

async function swipe(from, to, steps = 8, stepMs = 16) {
	const point = (x, y) => [{ x, y, id: 1 }];
	await cdp.send('Input.dispatchTouchEvent', {
		type: 'touchStart',
		touchPoints: point(from.x, from.y)
	});
	for (let i = 1; i <= steps; i++) {
		await cdp.send('Input.dispatchTouchEvent', {
			type: 'touchMove',
			touchPoints: point(
				from.x + ((to.x - from.x) * i) / steps,
				from.y + ((to.y - from.y) * i) / steps
			)
		});
		await T(stepMs);
	}
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await T(700);
}
const state = () =>
	page.evaluate(() => {
		const node = document.querySelector('[data-drag]');
		const box = node?.getBoundingClientRect();
		return {
			path: location.pathname,
			drag: node?.getAttribute('data-drag') ?? null,
			video: !!document.querySelector('video'),
			box: box && {
				x: Math.round(box.x),
				y: Math.round(box.y),
				w: Math.round(box.width),
				h: Math.round(box.height)
			}
		};
	});
const centre = async () => {
	const s = await state();
	return { x: s.box.x + s.box.w / 2, y: s.box.y + s.box.h / 2 };
};

await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
await waitPage(page, 2500);
await page.waitForSelector('a[href*="/watch/"]', { timeout: 20000 });
await page.evaluate(() => document.querySelector('a[href*="/watch/"]').click());
await page.waitForSelector('video', { timeout: 20000 });
await T(4500);
print({ step: 'watch', ...(await state()) });
// A drag on the video, away from its controls: the top strip.
let c = await centre();
await swipe({ x: c.x, y: c.y - 60 }, { x: c.x, y: c.y + 230 });
await T(3000);
print({ step: 'swipe-down', ...(await state()), errors });
await page.screenshot({ path: file('phone', 'mini-docked') });

// Short sideways swipe: snaps back.
c = await centre();
await swipe({ x: c.x, y: c.y }, { x: c.x - 70, y: c.y });
print({ step: 'short-sideways', ...(await state()) });

// Long swipe: dismissed.
c = await centre();
await swipe({ x: c.x + 60, y: c.y }, { x: c.x - 150, y: c.y }, 8, 16);
print({ step: 'long-sideways', ...(await state()), errors });
await page.screenshot({ path: file('phone', 'mini-dismissed') });
await browser.close();
