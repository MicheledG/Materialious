// What Previous goes back to on the TV (src/lib/tv/nav.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	currentScreen,
	flushGone,
	openPrevious,
	openVideo,
	pop,
	push,
	setRoot,
	whenGone
} from '../src/lib/tv/nav.js';

// push() remembers what had focus.
Object.assign(globalThis, { document: { activeElement: null } });

const watching = () => {
	const screen = currentScreen();
	assert.equal(screen?.kind, 'watch');
	return screen?.kind === 'watch'
		? [screen.videoId, (screen.played ?? []).map((entry) => entry.videoId)]
		: [];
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

test('Previous inside a playlist stays in it', () => {
	setRoot({ kind: 'home' });
	openVideo('a', 'PL1');
	openVideo('b', 'PL1');
	openPrevious();
	const screen = currentScreen();
	assert.ok(screen?.kind === 'watch');
	assert.deepEqual([screen.videoId, screen.playlistId], ['a', 'PL1']);
});

test('a short keeps its own shelf while another one plays above it', () => {
	setRoot({ kind: 'home' });
	const ids = () => {
		const screen = currentScreen();
		return screen?.kind === 'watch' ? screen.shortIds : undefined;
	};
	openVideo('s1', null, undefined, true, ['s1', 's2']);
	openVideo('s2', null, undefined, true);
	assert.deepEqual(ids(), ['s1', 's2']);
	push({ kind: 'channel', id: 'UC1' });
	openVideo('c1', null, undefined, true, ['c1', 'c2']);
	assert.deepEqual(ids(), ['c1', 'c2']);
	pop();
	pop();
	assert.deepEqual(ids(), ['s1', 's2']);
});

test('what waits for a screen to be left runs once, when it leaves the stack', () => {
	setRoot({ kind: 'home' });
	openVideo('a');
	const uid = currentScreen()!.uid;
	let runs = 0;
	push({ kind: 'channel', id: 'UC1' });
	whenGone(uid, () => runs++);
	pop();
	assert.equal(runs, 0);
	setRoot({ kind: 'home' });
	setRoot({ kind: 'subs' });
	assert.equal(runs, 1);
});

test('a cancelled wait never runs, and a screen already gone runs at once', () => {
	setRoot({ kind: 'home' });
	openVideo('a');
	const uid = currentScreen()!.uid;
	let runs = 0;
	whenGone(uid, () => runs++)();
	setRoot({ kind: 'home' });
	assert.equal(runs, 0);
	whenGone(uid, () => runs++);
	assert.equal(runs, 1);
});

test('what waits runs at once, and only once, before the profile changes', () => {
	setRoot({ kind: 'home' });
	openVideo('a');
	const uid = currentScreen()!.uid;
	let runs = 0;
	push({ kind: 'channel', id: 'UC1' });
	whenGone(uid, () => runs++);
	flushGone();
	assert.equal(runs, 1);
	flushGone();
	setRoot({ kind: 'home' });
	assert.equal(runs, 1);
});
