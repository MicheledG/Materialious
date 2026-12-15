// Lists the nodes axe reports for the `region` rule (content outside any landmark).
import { readFileSync } from 'node:fs';
import { base, launch, open, waitPage, print } from './webrHarness.mjs';

const axe = readFileSync(
	process.env.AXE ?? '/tmp/webr/axe/node_modules/axe-core/axe.min.js',
	'utf8'
);
const browser = await launch();
for (const [envName, route] of [
	['d1440', '/'],
	['d1440', '/watch/vid00000000'],
	['d1440', '/search/risotto']
]) {
	const { page } = await open(browser, envName);
	await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 3000);
	await page.addScriptTag({ content: axe });
	const result = await page.evaluate(async () =>
		axe.run(document, { runOnly: ['region'], resultTypes: ['violations'] })
	);
	for (const violation of result.violations)
		for (const node of violation.nodes)
			print({ route, target: node.target.join(' '), html: node.html.slice(0, 160) });
}
await browser.close();
