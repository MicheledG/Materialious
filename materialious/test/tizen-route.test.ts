import assert from 'node:assert/strict';
import { test } from 'node:test';

import { routePathname } from '../src/lib/route.ts';

const pathnameRouter = (pathname: string) => ({ pathname, hash: '' });

test('the pathname router answers with the pathname', () => {
	assert.equal(routePathname(pathnameRouter('/watch/dQw4w9WgXcQ')), '/watch/dQw4w9WgXcQ');
	assert.equal(routePathname(pathnameRouter('/')), '/');
});

test('the hash router answers with the route after the hash', () => {
	// The pathname under the Tizen build is the widget's file.
	const file = { pathname: '/widget/res/www/index.html', hash: '#/setup' };

	assert.equal(routePathname(file), '/setup');
	assert.equal(routePathname({ ...file, hash: '#/watch/dQw4w9WgXcQ' }), '/watch/dQw4w9WgXcQ');
	assert.equal(routePathname({ ...file, hash: '#/' }), '/');
});

test('a query after the route is not part of it', () => {
	const file = { pathname: '/index.html', hash: '#/search?q=svelte&page=2' };

	assert.equal(routePathname(file), '/search');
});

test('a trailing slash is dropped, as SvelteKit resolves routes', () => {
	assert.equal(routePathname({ pathname: '/index.html', hash: '#/history/' }), '/history');
});

test('a hash that is not a route leaves the pathname to answer', () => {
	// A page's own anchor, `#comments`, with the pathname router.
	assert.equal(routePathname({ pathname: '/watch/x', hash: '#comments' }), '/watch/x');
	assert.equal(routePathname({ pathname: '/index.html', hash: '' }), '/index.html');
});
