// What Previous goes back to on the TV (src/lib/tv/nav.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { currentScreen, openPrevious, openVideo, push, setRoot } from '../src/lib/tv/nav.js';

// push() remembers what had focus.
Object.assign(globalThis, { document: { activeElement: null } });

const watching = () => {
	const screen = currentScreen();
	assert.equal(screen?.kind, 'watch');
	return screen?.kind === 'watch' ? [screen.videoId, screen.played ?? []] : [];
};

test('videos replaced by the next one can be gone back to', () => {
	setRoot({ kind: 'home' });
	openVideo('a');
	openVideo('b');
	openVideo('b', null, 12);
	openVideo('c');
	assert.deepEqual(watching(), ['c', ['a', 'b']]);
	openPrevious();
	assert.deepEqual(watching(), ['b', ['a']]);
	openPrevious();
	openPrevious();
	assert.deepEqual(watching(), ['a', []]);
});

test('a video opened from another screen starts afresh', () => {
	setRoot({ kind: 'home' });
	openVideo('a');
	openVideo('b');
	push({ kind: 'channel', id: 'UC1' });
	openVideo('c');
	assert.deepEqual(watching(), ['c', []]);
});
