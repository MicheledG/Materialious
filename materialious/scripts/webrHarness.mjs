// Shared set-up of the web rounds' Playwright checks: the mocks of newuiShots.mjs, the new interface
// switched on, one context per environment. Each check script prints one JSON line per check.
//
//   node scripts/webrWatch.mjs --base http://127.0.0.1:5611 --out /tmp/webr/shots
import { mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { serialize } from '@macfja/serializer';
import { chromium, devices, mockApi, mockBackend, storageFor, waitPage } from './newuiShots.mjs';

export const args = Object.fromEntries(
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
export const base = args.base ?? 'http://127.0.0.1:5611';
export const out = path.resolve(args.out ?? '/tmp/webr/shots');
mkdirSync(out, { recursive: true });
export const T = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const print = (line) => console.log(JSON.stringify(line));
export const file = (env, what) => path.join(out, `${env}-${what}.png`);
export { waitPage };

export const ENVS = {
	phone: { w: 390, h: 844, touch: true, device: 'Pixel 7' },
	ipadP: { w: 834, h: 1194, touch: true, device: 'iPad Pro 11' },
	d1440: { w: 1440, h: 900, touch: false }
};

const executablePath =
	process.env.PLAYWRIGHT_CHROMIUM ??
	path.join(
		homedir(),
		'.cache/ms-playwright',
		readdirSync(path.join(homedir(), '.cache/ms-playwright'))
			.filter((n) => n.startsWith('chromium-'))
			.sort()
			.at(-1),
		'chrome-linux64/chrome'
	);
// `--h2 1` serves over TLS (webrStatic.mjs): the self-signed certificate is accepted and the mocked
// plain-http API (a mixed-content fetch from an https page) is let through.
export const launch = () =>
	chromium.launch({
		executablePath,
		args:
			args.h2 === '1'
				? ['--allow-running-insecure-content', '--disable-features=PrivateNetworkAccessChecks']
				: []
	});

/**
 * A page in `envName` with the mocked API. `routes` maps an Invidious api path (`auth/feed`) to
 * data or to a function of the decoded request url; `entries` adds device storage.
 */
export async function open(
	browser,
	envName,
	{ routes = {}, entries = {}, scale = 1, locale = args.locale || 'en-US' } = {}
) {
	const env = ENVS[envName];
	const context = await browser.newContext({
		...(env.device ? devices[env.device] : {}),
		viewport: { width: env.w, height: env.h },
		hasTouch: env.touch,
		locale,
		ignoreHTTPSErrors: true,
		...(process.env.WEBR_NOSW ? { serviceWorkers: 'block' } : {})
	});
	await context.addInitScript(
		(data) => {
			for (const [key, value] of Object.entries(data.entries))
				if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
			sessionStorage.setItem('picked', '1');
			if (data.scale !== 1)
				document.addEventListener('DOMContentLoaded', () => {
					document.documentElement.style.fontSize = `${data.scale * 100}%`;
				});
		},
		{
			scale,
			entries: {
				...storageFor(),
				newInterface: serialize(true),
				defaultPage: serialize('/'),
				...entries
			}
		}
	);
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await mockApi(page, new Set());
	await mockBackend(page, {});
	for (const [api, data] of Object.entries(routes)) {
		await page.route(
			(url) =>
				decodeURIComponent(url.href).replace(/\?.*/, '').endsWith(`mock.invidious/api/v1/${api}`),
			async (route) => {
				if (route.request().method() === 'OPTIONS') return route.fallback();
				const body =
					typeof data === 'function' ? data(decodeURIComponent(route.request().url())) : data;
				const resolved = await body;
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
					body: JSON.stringify(resolved)
				});
			}
		);
	}
	return { context, page, env, errors };
}
