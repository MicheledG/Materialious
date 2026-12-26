// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	extractYouTubeUrl,
	parseTime,
	parseYouTubeTarget,
	targetPath
} from '../src/lib/shareTarget.ts';

const ID = 'dQw4w9WgXcQ';
const UC = 'UCH-_hzb2ILSCo9ftVSnrCIQ';
const paths = {
	watch: (id: string) => `/watch/${id}`,
	playlist: (id: string) => `/playlist/${id}`,
	channel: (id: string) => `/channel/${id}`
};
const go = (raw: string) => {
	const target = parseYouTubeTarget(raw);
	return target && targetPath(target, paths);
};

test('video links in every shape open the watch page', () => {
	for (const link of [
		`https://www.youtube.com/watch?v=${ID}`,
		`https://m.youtube.com/watch?v=${ID}&feature=share`,
		`https://music.youtube.com/watch?v=${ID}`,
		`https://youtu.be/${ID}?si=abc`,
		`https://www.youtube.com/shorts/${ID}`,
		`https://www.youtube.com/live/${ID}?feature=share`,
		`https://www.youtube.com/embed/${ID}`,
		`youtube.com/watch?v=${ID}`
	]) {
		assert.equal(go(link), `/watch/${ID}`, link);
	}
});

test('a link to a Short opens the Shorts viewer, unless Shorts are hidden', () => {
	const target = parseYouTubeTarget(`https://www.youtube.com/shorts/${ID}?si=abc`)!;
	assert.equal(
		targetPath(target, { ...paths, short: (id) => `/shorts?v=${id}` }),
		`/shorts?v=${ID}`
	);
	assert.equal(targetPath(target, paths), `/watch/${ID}`);
});

test('a timestamp is carried as time, in seconds or h/m/s', () => {
	assert.equal(go(`https://youtu.be/${ID}?t=90`), `/watch/${ID}?time=90`);
	assert.equal(go(`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`), `/watch/${ID}?time=3723`);
	assert.equal(go(`https://www.youtube.com/embed/${ID}?start=15`), `/watch/${ID}?time=15`);
	assert.equal(go(`https://youtu.be/${ID}?t=0`), `/watch/${ID}`);
	assert.equal(parseTime('soon'), undefined);
});

test('a video inside a playlist keeps the playlist', () => {
	assert.equal(
		go(`https://www.youtube.com/watch?v=${ID}&list=PLabcdefghij12`),
		`/watch/${ID}?playlist=PLabcdefghij12`
	);
});

test('playlist links open the playlist page', () => {
	assert.equal(
		go('https://www.youtube.com/playlist?list=PLabcdefghij12'),
		'/playlist/PLabcdefghij12'
	);
	assert.equal(
		go('https://www.youtube.com/embed/videoseries?list=PLabcdefghij12'),
		'/playlist/PLabcdefghij12'
	);
});

test('channel links open the channel page, handles resolve at the root', () => {
	assert.equal(go(`https://www.youtube.com/channel/${UC}`), `/channel/${UC}`);
	assert.equal(go('https://www.youtube.com/@SomeHandle'), '/@SomeHandle');
	assert.equal(go('https://m.youtube.com/@SomeHandle/videos'), '/@SomeHandle');
});

test('anything else is not a target', () => {
	assert.equal(go('https://example.com/watch?v=' + ID), null);
	assert.equal(go('https://www.youtube.com/'), null);
	assert.equal(go('https://www.youtube.com/watch?v=short'), null);
	assert.equal(go('https://www.youtube.com/channel/nope'), null);
	assert.equal(go('not a url at all'), null);
});

test('the link is found inside shared text and is first-match', () => {
	assert.equal(
		extractYouTubeUrl('Great video', `Watch this: https://youtu.be/${ID}?t=5.`),
		`https://youtu.be/${ID}?t=5`
	);
	assert.equal(extractYouTubeUrl(null, '', 'nothing here'), null);
	assert.equal(
		extractYouTubeUrl(`https://youtu.be/${ID}`, 'https://youtu.be/aaaaaaaaaaa'),
		`https://youtu.be/${ID}`
	);
});
