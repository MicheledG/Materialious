// What `npm run build:tizen` asks of SvelteKit, as opposed to the default build
// (docs/FORK.md, "Tizen TV").
//
// A packaged TV app runs from `file://`: the page is index.html somewhere under
// the widget folder, and the filesystem root is not the site. So the build must
// reference every asset relative to the page (`/_app/...` resolves to
// `file:///_app/...` and 404s), and it must not route on the pathname, which
// there is the widget's own path. Both need a setting from the Vite config, which
// is not unit tested; the decisions are here, tested by test/tizen-site.test.ts.

/**
 * SvelteKit's `paths.relative`, given the build's environment: relative assets
 * in the Tizen build, and unset (SvelteKit's own default) everywhere else.
 */
export function tizenPaths(env) {
	return env.MATERIALIOUS_TIZEN_BUILD === 'true' ? { relative: true } : undefined;
}

/**
 * SvelteKit's `router`, given the build's environment: the hash router in the
 * Tizen build — the route is the part of the URL after `#` — and unset (the
 * pathname router) everywhere else. Under file:// the pathname is the widget's,
 * so it would match no route.
 */
export function tizenRouter(env) {
	return env.MATERIALIOUS_TIZEN_BUILD === 'true' ? { type: 'hash' } : undefined;
}
