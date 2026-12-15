import { base, launch, open, print, waitPage } from './webrHarness.mjs';
const browser = await launch();
const { page } = await open(browser, 'phone');
await page.goto(`${base}${process.argv[2] ?? '/search/risotto'}`, {
	waitUntil: 'domcontentloaded'
});
await waitPage(page, 3000);
print(
	await page.evaluate(
		(sel) =>
			[...document.querySelectorAll(sel)].map((e) => ({
				text: e.textContent,
				label: e.getAttribute('aria-label'),
				disabled: e.disabled
			})),
		process.argv[3] ?? '[data-slot="select-trigger"]'
	)
);
await browser.close();
