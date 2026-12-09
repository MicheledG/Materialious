// The route a page load is for, as a pathname.
//
// SvelteKit answers `url` with the page's route: the pathname with its pathname
// router, and with its hash router (the Tizen build, scripts/tizenSite.mjs) the
// pathname of the widget file and the route in the hash, `#/watch/…`. A load
// function that decides what to show from the route — the app's does, for the
// setup page and the login page — reads it here. A URL, or what a URL has, so it
// can be unit tested with `node --test`.

/** The route's pathname: `url.pathname`, or the path after `#` when there is one. */
export function routePathname(url: { pathname: string; hash: string }): string {
	// The dev server's pathname router throws when a load reads `url.hash`.
	let hash = '';
	try {
		hash = url.hash;
	} catch {
		return url.pathname;
	}
	if (!hash.startsWith('#/')) return url.pathname;

	const path = hash.slice(1).split(/[?#]/)[0];
	return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}
