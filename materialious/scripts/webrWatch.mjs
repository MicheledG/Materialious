// Watch page checks of the web rounds: the description keeps its times as seek links.
import { ENVS, T, file, launch, base, open, print, waitPage } from './webrHarness.mjs';

const browser = await launch();
for (const envName of process.argv.includes('--all') ? Object.keys(ENVS) : ['phone', 'd1440']) {
	const { page, errors } = await open(browser, envName);
	await page.goto(`${base}/watch/vid00000000`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 3500);
	await page
		.getByText(/views ·/)
		.first()
		.click({ timeout: 5000 });
	await T(500);
	const links = await page
		.locator('a[data-seek]')
		.evaluateAll((els) =>
			els.map((e) => ({
				text: e.textContent,
				seek: e.dataset.seek,
				h: Math.round(e.getBoundingClientRect().height)
			}))
		);
	print({ env: envName, check: 'description-links', links, errors });
	await page.screenshot({ path: file(envName, 'description') });
	const before = await page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);
	await page.locator('a[data-seek="60"]').first().click();
	await T(1200);
	const after = await page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);
	print({ env: envName, check: 'description-seek', before, after, url: page.url() });
	await page.context().close();
}
await browser.close();
