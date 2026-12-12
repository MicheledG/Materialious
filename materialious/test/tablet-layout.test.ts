// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { viewsLabel } from '../src/lib/numbers.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('viewsLabel adds the suffix once', () => {
	assert.equal(viewsLabel('250K', 'views'), '250K views');
	assert.equal(viewsLabel('250K views', 'views'), '250K views');
	assert.equal(viewsLabel('250.000 visualizzazioni', 'visualizzazioni'), '250.000 visualizzazioni');
	assert.equal(viewsLabel(undefined, 'views'), '');
	assert.equal(viewsLabel(1200, 'views'), '1200 views');
});

test('the search dialog does not steal focus back to its trigger on close', () => {
	assert.match(read('src/lib/newui/SearchDialog.svelte'), /onCloseAutoFocus=\{\(event\) => event\.preventDefault\(\)\}/);
});

test('both interfaces give touch screens 44 px targets', () => {
	for (const f of ['src/lib/newui/tailwind.css', 'src/lib/css/global.css']) {
		const css = read(f);
		assert.match(css, /@media \(pointer: coarse\)/, f);
		assert.match(css, /44px|2\.75rem/, f);
	}
});

test('the player control row keeps its buttons at a fixed size', () => {
	const css = read('src/lib/components/player/Player.svelte');
	assert.match(css, /#player-controls > nav > nav > :global\(button:not\(\.chip\)\)/);
	assert.match(css, /inline-size:\s*2\.75rem/);
});

test('the watch page lays related videos in columns on a tablet in portrait', () => {
	assert.match(read('src/routes/(app)/watch/[slug]/+page.svelte'), /watch-related/);
	assert.match(read('src/lib/newui/watch/WatchChrome.svelte'), /@2xl:grid-cols-2/);
});
