// The app renders in the browser only, and no page is prerendered.
//
// A page option takes a server file to apply to the build: `ssr` here saves the
// server from importing the browser code `+layout.ts` loads (SvelteKit otherwise
// loads that layout during the build, to analyse it), and `prerender` stops a
// fallback page being written for a static build.
//
// The Tizen build sets this file aside (scripts/tizenRoutes.mjs): a hash router
// refuses page options on a page, and the site's start page is the page's own.
export const ssr = false;
export const prerender = false;
