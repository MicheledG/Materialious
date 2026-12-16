import adapterStatic from '@sveltejs/adapter-static';
import adapterNode from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { withPwa } from '@vite-pwa/sveltekit';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import pkg from './package.json';
import path from 'path';
import { resolveForkBuild } from './scripts/forkBuild.mjs';
import { FORK_NAME } from './src/lib/forkBuild';
import tizenPolyfills from './scripts/tizenPolyfills.mjs';
import { tizenPaths, tizenRouter } from './scripts/tizenSite.mjs';

const useSsr = process.env.PUBLIC_BUILD_WITH_BACKEND === 'true';

// The fork's identity: the FORK_BUILD env var, else computed from git, else
// undefined — an upstream build then shows nothing special. See docs/FORK.md.
const forkBuild = resolveForkBuild(pkg.version as string, __dirname);

// `npm run build:tizen` sets this: the static site is written to build-tizen/ and
// lowered for the Chromium 69 of a Samsung Tizen 5.5 TV (scripts/tizenPolyfills.mjs,
// scripts/tizenBundle.mjs). Its pages run from file://, so their assets are
// relative and their routes are the hash (scripts/tizenSite.mjs). The default
// build does not set it and is unchanged. See docs/FORK.md, "Tizen TV".
const tizen = process.env.MATERIALIOUS_TIZEN_BUILD === 'true';

// The Tizen build's pages are prerendered (its server layout, scripts/tizenRoutes.mjs)
// and its site is otherwise the assets: no fallback, which SvelteKit writes with
// absolute paths whatever `paths.relative` says.
const adapter = useSsr
	? adapterNode({ out: 'build', precompress: true })
	: tizen
		? adapterStatic({ pages: 'build-tizen', assets: 'build-tizen' })
		: adapterStatic({ fallback: 'index.html', pages: 'build' });

// Undefined outside the Tizen build, where both keep SvelteKit's defaults.
// The node build has no fallback file: the worker keeps `/`, which is the same page for every route
// only if its assets and base are absolute (SvelteKit's default there is relative to the route's depth).
const paths = tizenPaths(process.env) ?? (useSsr ? { relative: false } : undefined);
const router = tizenRouter(process.env);

// The app never draws Shaka's own controls, so every build takes the library without its UI (a
// third smaller over the wire). Browsers get the ES2021 build; the TV runs Chromium 69 and the
// Android TV WebView may be old, so those keep the lowered one.
const shakaBuild =
	tizen || process.env.ANDROID_TV_BUILD === 'true'
		? 'shaka-player.compiled'
		: 'shaka-player.compiled-es2021';

export default defineConfig({
	resolve: {
		alias: {
			'shaka-player/dist/shaka-player.ui': path.resolve(
				`./node_modules/shaka-player/dist/${shakaBuild}.js`
			),
			'#lib/android/tvUpdater': path.resolve(
				process.env.ANDROID_TV_BUILD === 'true'
					? './src/lib/android/tvUpdater.ts'
					: './src/lib/android/tvUpdaterDisabled.ts'
			),
			'#lib/desktop/updater': path.resolve(
				process.env.ELECTRON_BUILD === 'true'
					? './src/lib/desktop/updater.ts'
					: './src/lib/desktop/updaterDisabled.ts'
			),
			'#lib': path.resolve('./src/lib')
		},
		extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json', '.svelte']
	},
	plugins: [
		// The new interface's stylesheet (src/lib/newui/tailwind.css). The Tizen build never
		// loads it: its Chromium 69 cannot read it (docs/NEW-UI.md, "TV").
		...(tizen ? [] : [tailwindcss()]),
		withPwa(
			{
				preprocess: vitePreprocess(),
				adapter,
				version: { name: pkg.version },
				...(tizen ? { output: { bundleStrategy: 'single' } } : {}),
				...(paths ? { paths } : {}),
				...(router ? { router } : {})
			},
			{
				// Nothing registers the worker by itself: src/lib/offline.ts does, in the browser
				// build only. The Tizen build keeps its generated worker, which no page loads.
				injectRegister: false,
				...(tizen
					? {}
					: {
							strategies: 'buildSW' as const,
							filename: 'sw.js',
							buildSW: {
								swSrc: 'src/sw.ts',
								// No pages are prerendered, so the default glob never matches.
								globStrict: false,
								globPatterns: ['icon*.png', 'logo.svg', 'manifest.webmanifest'],
								globIgnores: ['**/node_modules/**/*', 'server/**', 'client/nodejsAndroid/**']
							}
						}),
				maximumFileSizeToCacheInBytes: tizen ? 20000000 : 4000000,
				generateSW: {
					// No pages are prerendered, so the default `prerendered/**` glob never matches.
					globStrict: false,
					// Keeps the plugin's defaults; adds the Android on-device Node.js bundle,
					// which runs in the native Node.js runtime and never in the browser.
					globIgnores: ['**/node_modules/**/*', 'server/**', 'client/nodejsAndroid/**']
				},
				manifest: {
					description: 'Modern material design for YouTube and Invidious.',
					// The logo's own colours (the native app's launcher icon), not the old purple.
					theme_color: '#2A1480',
					background_color: '#0D0530',
					icons: [
						{
							purpose: 'any',
							sizes: '192x192',
							src: 'icon192-any.png',
							type: 'image/png'
						},
						{
							purpose: 'maskable',
							sizes: '512x512',
							src: 'icon512-maskable.png',
							type: 'image/png'
						},
						{
							purpose: 'any',
							sizes: '512x512',
							src: 'icon512-any.png',
							type: 'image/png'
						}
					],
					display: 'standalone',
					categories: ['entertainment', 'video'],
					// Links the installed app is asked to open reuse its window.
					// Browsers do not let a page claim youtube.com links (that takes a
					// file on youtube.com's own origin), so those arrive through the
					// share sheet below instead.
					launch_handler: { client_mode: ['navigate-existing', 'auto'] },
					handle_links: 'preferred',
					shortcuts: [
						{
							name: 'Subscriptions',
							url: '/subscriptions',
							icons: [{ src: 'icon192-any.png', sizes: '192x192', type: 'image/png' }]
						},
						{
							name: 'Playlists',
							url: '/playlists',
							icons: [{ src: 'icon192-any.png', sizes: '192x192', type: 'image/png' }]
						},
						{
							name: 'Library',
							url: '/library',
							icons: [{ src: 'icon192-any.png', sizes: '192x192', type: 'image/png' }]
						},
						{
							name: 'History',
							url: '/history',
							icons: [{ src: 'icon192-any.png', sizes: '192x192', type: 'image/png' }]
						}
					],
					// Lets the installed app take a link from the system share sheet;
					// /share finds the YouTube link and opens its page.
					share_target: {
						action: '/share',
						method: 'GET',
						params: { title: 'title', text: 'text', url: 'url' }
					},
					name: 'Materialious',
					short_name: 'Materialious'
				}
			}
		),
		// The TV runs Chromium 69: tizenPolyfills() defines the APIs it lacks, and
		// scripts/tizenPostBuild.mjs lowers the syntax and the stylesheets once the
		// site is written. Not @vitejs/plugin-legacy: SvelteKit writes its pages
		// without Vite's HTML hooks, so it would have nowhere to put the copy it prints.
		...(tizen ? [tizenPolyfills()] : [])
	],
	ssr: {
		noExternal: ['beercss']
	},
	define: {
		'import.meta.env.APP_VERSION': JSON.stringify(pkg.version),
		// Undefined for an upstream build: the About page and /api/config then say nothing.
		'import.meta.env.FORK_BUILD': JSON.stringify(forkBuild),
		'import.meta.env.FORK_NAME': JSON.stringify(FORK_NAME),
		'import.meta.env.ANDROID_TV_BUILD': JSON.stringify(process.env.ANDROID_TV_BUILD === 'true'),
		'import.meta.env.TIZEN_BUILD': JSON.stringify(tizen),
		// The browser builds, static and node: not the Tizen TV (file://, no worker) nor Electron.
		'import.meta.env.PWA_OFFLINE': JSON.stringify(!tizen && process.env.ELECTRON_BUILD !== 'true'),
		'import.meta.env.ELECTRON_BUILD': JSON.stringify(process.env.ELECTRON_BUILD === 'true')
	},
	build: {
		rolldownOptions: {
			output: {
				// Each Lucide icon is a module of its own and the first screens use dozens: one chunk
				// replaces dozens of requests, each a round trip on a slow link.
				codeSplitting: {
					groups: [
						{ name: 'icons', test: /node_modules[\\/]@lucide[\\/]svelte[\\/]/ },
						// The component kit the shell and every dialog share: dozens of one-kilobyte
						// modules that each cost a request and a gzip header of their own.
						{
							name: 'ui-kit',
							test: /node_modules[\\/](bits-ui|svelte-toolbelt|runed|svelte-sonner)[\\/]|src[\\/]lib[\\/]newui[\\/]ui[\\/]/,
							minShareCount: 2
						}
					]
				}
			}
		}
	},
	server: {
		fs: {
			allow: ['static/inter.ttf']
		}
	}
});
