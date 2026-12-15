// axe-core on the main pages of the new interface, phone and desktop, light and dark, on the
// mocks. Prints one JSON line per page with the violations by impact; exit code 1 on any
// serious or critical one.
//
//   AXE=/tmp/webr/axe/node_modules/axe-core/axe.min.js node scripts/webrAxe.mjs [--themes dark,light]
import { readFileSync } from 'node:fs';
import { base, args, launch, open, print, waitPage } from './webrHarness.mjs';

const axe = readFileSync(
	process.env.AXE ?? '/tmp/webr/axe/node_modules/axe-core/axe.min.js',
	'utf8'
);
const PAGES = {
	home: '/',
	subscriptions: '/subscriptions',
	watch: '/watch/vid00000000',
	search: '/search/risotto',
	library: '/library',
	channel: '/channel/UC_anna',
	history: '/history',
	playlists: '/playlists',
	settings: '/settings'
};
const only = args.pages?.split(',') ?? Object.keys(PAGES);
const envs = (args.envs ?? 'phone,d1440').split(',');
const browser = await launch();
let bad = 0;
for (const envName of envs) {
	const { page } = await open(browser, envName);
	for (const name of only) {
		await page.goto(`${base}${PAGES[name]}`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 3000);
		await page.addScriptTag({ content: axe });
		const result = await page.evaluate(async () =>
			axe.run(document, { resultTypes: ['violations'] })
		);
		const counts = {};
		for (const v of result.violations) counts[v.impact] = (counts[v.impact] ?? 0) + v.nodes.length;
		const serious = result.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
		if (serious.length) bad++;
		print({
			env: envName,
			page: name,
			counts,
			rules: result.violations.map((v) => `${v.impact}:${v.id}:${v.nodes.length}`),
			detail: serious.flatMap((v) =>
				v.nodes
					.slice(0, 3)
					.map((n) => ({
						rule: v.id,
						target: n.target.join(' '),
						html: n.html.slice(0, 140),
						why: n.any[0]?.message ?? n.failureSummary?.slice(0, 160)
					}))
			)
		});
	}
	await page.context().close();
}
await browser.close();
process.exit(bad ? 1 : 0);
