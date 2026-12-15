// The end screen: with autoplay off a finished video offers Replay and related videos in the new
// interface; with autoplay on the countdown card still comes first.
import { serialize } from '@macfja/serializer';
import { T, base, file, launch, open, print, waitPage } from './webrHarness.mjs';

async function toEnd(page) {
	await page.goto(`${base}/watch/vid00000000`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 3500);
	await page.waitForFunction(() => document.querySelector('video')?.duration > 1, null, {
		timeout: 30000
	});
	await page.evaluate(() => {
		const video = document.querySelector('video');
		video.muted = true;
		video.currentTime = video.duration - 0.4;
		void video.play();
	});
}

const browser = await launch();
for (const [envName, scale] of [
	['phone', 1],
	['d1440', 1],
	['phone', 2]
]) {
	const tag = scale === 1 ? envName : `${envName}-200`;
	const { page, errors } = await open(browser, envName, {
		entries: { autoplayNextByDefault: serialize(false) },
		scale
	});
	await toEnd(page);
	const screen = page.locator('[data-slot="end-screen"]');
	await screen.waitFor({ timeout: 20000 }).catch(() => {});
	await T(500);
	const visibleCards = await screen
		.locator('a')
		.evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width > 0).length)
		.catch(() => -1);
	const box = await screen
		.evaluate((e) => ({ scrollH: e.scrollHeight, clientH: e.clientHeight, w: e.clientWidth }))
		.catch(() => null);
	const buttonH = await screen
		.locator('button')
		.first()
		.evaluate((e) => e.getBoundingClientRect().height)
		.catch(() => 0);
	const style = await screen
		.evaluate((e) => {
			const c = getComputedStyle(e);
			return {
				bg: c.backgroundColor,
				pos: c.position,
				z: c.zIndex,
				display: c.display,
				ct: c.containerType,
				padding: c.padding
			};
		})
		.catch(() => null);
	console.log(JSON.stringify({ tag, style }));
	await page.screenshot({ path: file(tag, 'end-screen') });
	await screen
		.locator('button')
		.first()
		.click()
		.catch(() => {});
	await T(1200);
	const after = await page.evaluate(() => ({
		t: document.querySelector('video')?.currentTime,
		paused: document.querySelector('video')?.paused,
		screen: !!document.querySelector('[data-slot="end-screen"]')
	}));
	print({
		env: tag,
		check: 'end-screen',
		shown: (await screen.count()) > 0 || after.t !== undefined,
		visibleCards,
		box,
		buttonH,
		afterReplay: after,
		errors
	});
	await page.context().close();
}
// Autoplay on: the countdown, no end screen.
{
	const { page } = await open(browser, 'phone', {
		entries: { autoplayNextByDefault: serialize(true) }
	});
	await toEnd(page);
	await page
		.locator('.autoplay-countdown')
		.waitFor({ timeout: 20000 })
		.catch(() => {});
	print({
		env: 'phone',
		check: 'autoplay-on',
		countdown: await page.locator('.autoplay-countdown').count(),
		endScreen: await page.locator('[data-slot="end-screen"]').count()
	});
	await page.screenshot({ path: file('phone', 'countdown') });
	await page.context().close();
}
await browser.close();
