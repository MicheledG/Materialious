// SponsorBlock split checks: the default modes, the auto-skip notice with Undo, the manual Skip
// button, and the settings rows (at 200 % text), against a mocked Invidious and SponsorBlock.
//
//   node scripts/sbShots.mjs --base http://127.0.0.1:5731 --out /tmp/sb
import { T, file, launch, base, open, print, waitPage } from './webrHarness.mjs';

const SEGMENTS = [
	{ category: 'sponsor', segment: [12, 20], UUID: 'uuid-sponsor', videoDuration: 120 },
	{ category: 'intro', segment: [40, 50], UUID: 'uuid-intro', videoDuration: 120 }
];

async function mockSponsorBlock(page) {
	await page.route('**/api/skipSegments*', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
			body: JSON.stringify(SEGMENTS)
		})
	);
}

const time = (page) => page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);
const seek = (page, to) =>
	page.evaluate((to) => {
		const video = document.querySelector('video');
		video.currentTime = to;
		video.play().catch(() => {});
	}, to);

async function playerReady(page) {
	await page.goto(`${base}/watch/vid00000000`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 3500);
	await page.waitForFunction(() => document.querySelector('video')?.readyState >= 3, null, {
		timeout: 20000
	});
	await T(1500);
}

let failed = false;
const check = (name, ok, detail = {}) => {
	if (!ok) failed = true;
	print({ check: name, ok, ...detail });
};

const browser = await launch();
for (const envName of ['phone', 'd1440']) {
	// Nothing stored: the defaults apply (sponsor automatic; intro manual is stored below).
	const { context, page, errors } = await open(browser, envName);
	await mockSponsorBlock(page);
	await playerReady(page);
	await page.evaluate(() => {
		// Never-set key: intro is off, so the manual offer needs the stored mode.
		const stored = localStorage.getItem('sponsorBlockCategoriesv2');
		window.__stored = stored;
	});
	const stored = await page.evaluate(() => window.__stored);
	check('default-key-not-stored-or-default', stored === null || /sponsor/.test(stored), { stored });

	await seek(page, 9);
	await page.waitForFunction(() => document.querySelector('video').currentTime > 20.5, null, {
		timeout: 15000
	});
	const notice = page.locator('[data-player-notice]');
	await notice.waitFor({ timeout: 5000 });
	const text = (await notice.innerText()).replace(/\s+/g, ' ');
	check('auto-skip-notice', /Skipped: Sponsor/.test(text) && /Undo/.test(text), { text });
	await T(400);
	await page.screenshot({ path: file(envName, 'auto-skip-notice') });
	const box = await notice.boundingBox();
	const player = await page.locator('video').first().boundingBox();
	// A finger's layout with its controls up keeps the bottom for them: the notice goes top left.
	const raisedOnPhone =
		envName === 'phone' && (await notice.evaluate((el) => el.classList.contains('raised')));
	check(
		raisedOnPhone ? 'notice-top-start' : 'notice-bottom-start',
		box.x - player.x < 40 &&
			(raisedOnPhone ? box.y - player.y : player.y + player.height - (box.y + box.height)) <
				(raisedOnPhone ? 40 : 120),
		{ box, player }
	);
	const bg = await notice.evaluate((el) => getComputedStyle(el).backgroundColor);
	print({ check: 'notice-colors', bg });

	// The notice leaves on its own after four seconds.
	await T(4600);
	check('notice-auto-dismiss-4s', (await notice.count()) === 0);

	// Skip again, then Undo: back to the start, and not skipped a second time.
	await seek(page, 9);
	await page.waitForFunction(() => document.querySelector('video').currentTime > 20.5, null, {
		timeout: 15000
	});
	await notice.waitFor({ timeout: 5000 });
	await notice.getByRole('button', { name: 'Undo' }).click();
	await T(300);
	const afterUndo = await time(page);
	check('undo-seeks-to-start', afterUndo < 13, { afterUndo });
	await T(2500);
	const later = await time(page);
	check('undo-not-reskipped', later < 20 && later > 11, { later });
	check('notice-gone-after-undo', (await notice.count()) === 0);

	// Manual mode for intro, stored the way the settings page stores it.
	await page.evaluate(() => {
		const read = JSON.parse(localStorage.getItem('sponsorBlockCategoriesv2') ?? 'null');
		window.__read = read;
	});
	print({ env: envName, check: 'errors', errors });
	await context.close();

	const manual = await open(browser, envName, {
		entries: {
			sponsorBlockCategoriesv2: JSON.stringify({
				sponsor: 'automatic',
				selfpromo: 'automatic',
				interaction: 'automatic',
				intro: 'manual'
			})
		}
	});
	await mockSponsorBlock(manual.page);
	await playerReady(manual.page);
	await seek(manual.page, 41);
	const skip = manual.page.locator('[data-player-skip]');
	await skip.waitFor({ timeout: 8000 });
	const label = (await skip.innerText()).trim();
	check('manual-skip-button', label === 'Skip: Intermission/Intro Animation', { label });
	const pos = await time(manual.page);
	check('manual-did-not-skip', pos < 45, { pos });
	await manual.page.screenshot({ path: file(envName, 'manual-skip-button') });
	const skipBox = await skip.boundingBox();
	const frame = await manual.page.locator('video').first().boundingBox();
	const skipRaisedOnPhone =
		envName === 'phone' && (await skip.evaluate((el) => el.classList.contains('raised')));
	check(
		skipRaisedOnPhone ? 'skip-top-start' : 'skip-bottom-end',
		skipRaisedOnPhone
			? skipBox.x - frame.x < 40 && skipBox.y - frame.y < 40
			: skipBox.x + skipBox.width > frame.x + frame.width - 40 &&
					skipBox.y + skipBox.height > frame.y + frame.height - 120,
		{ skipBox, frame }
	);
	// A label on two lines keeps clear of the pill's edges.
	const air = await skip.evaluate((el) => {
		const range = document.createRange();
		range.selectNodeContents(el);
		const text = range.getBoundingClientRect();
		const pill = el.getBoundingClientRect();
		return Math.min(text.top - pill.top, pill.bottom - text.bottom);
	});
	check('skip-label-padding', air >= 6, { air });
	await skip.click();
	await T(500);
	const skipped = await time(manual.page);
	check('manual-skip-lands-after-segment', skipped > 50.5, { skipped });
	await manual.context.close();
}

// Settings rows, at 200 % text, and a write read back through the synced key.
for (const envName of ['phone', 'd1440']) {
	const { context, page } = await open(browser, envName, { scale: 2 });
	await page.goto(`${base}/settings?section=sponsorblock`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 3000);

	const trigger = page.locator('#sponsorblock-intro');
	await trigger.scrollIntoViewIfNeeded();
	await page.screenshot({ path: file(envName, 'settings-200') });
	const initial = (await trigger.innerText()).trim();
	check('settings-intro-default-off', initial === 'Off', { initial });
	check(
		'settings-sponsor-default-auto',
		(await page.locator('#sponsorblock-sponsor').innerText()).trim() === 'Skip automatically'
	);
	await trigger.click();
	await page.getByRole('option', { name: 'Show skip button' }).click();
	await T(400);
	const written = await page.evaluate(() => localStorage.getItem('sponsorBlockCategoriesv2'));
	print({ check: 'stored-format', written });
	await page.reload({ waitUntil: 'domcontentloaded' });
	await waitPage(page, 3000);
	const readBack = (await page.locator('#sponsorblock-intro').innerText()).trim();
	check('settings-readback', readBack === 'Show skip button', { readBack });
	await page.locator('#sponsorblock-intro').scrollIntoViewIfNeeded();
	await page.screenshot({ path: file(envName, 'settings-200-set') });
	await context.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
