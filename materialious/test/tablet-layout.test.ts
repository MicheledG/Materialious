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

// The dialog used to keep focus away from the header field because the field opened it on focus.
// It opens on a click or a key now, so closing it returns focus and Tab goes on from there.
test('the header search field opens on a key or a click, and gets focus back', () => {
	const shell = read('src/lib/newui/Shell.svelte');
	assert.doesNotMatch(shell, /onfocus=\{\(\) => \(searchOpen = true\)\}/);
	assert.equal(shell.match(/onkeydown=\{openOnTyping\}/g)?.length, 2);
	assert.doesNotMatch(read('src/lib/newui/SearchDialog.svelte'), /onCloseAutoFocus/);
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
