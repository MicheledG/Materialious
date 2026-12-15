// The search results page: shots on phone, phone at 200 % text and desktop, plus the height of every
// control in the filter toolbar.
//
//   node scripts/webrSearch.mjs --base http://127.0.0.1:5621 --out /tmp/webr/shots
import { base, file, launch, open, print, waitPage } from './webrHarness.mjs';

const browser = await launch();
for (const [envName, scale] of [
	['phone', 1],
	['phone', 2],
	['d1440', 1]
]) {
	const tag = scale === 1 ? envName : `${envName}-200`;
	const { page, errors } = await open(browser, envName, { scale });
	await page.goto(`${base}/search/risotto`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 3500);
	const controls = await page
		.locator('[data-slot="search"] button, [data-slot="search"] [role="combobox"]')
		.evaluateAll((els) =>
			els
				.filter((e) => e.getBoundingClientRect().width > 0)
				.map((e) => ({
					text: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 24),
					w: Math.round(e.getBoundingClientRect().width),
					h: Math.round(e.getBoundingClientRect().height)
				}))
		);
	print({ tag, small: controls.filter((c) => c.h < 44).length, controls, errors });
	await page.screenshot({ path: file(tag, 'search') });
	await page.context().close();
}
await browser.close();
