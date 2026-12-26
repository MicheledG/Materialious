import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commentTimestamp, parseTimeParam, parseYouTubeLink } from '../src/lib/youtubeLink.ts';

const ID = 'dQw4w9WgXcQ';

test('times are read with or without units', () => {
	assert.equal(parseTimeParam('90'), 90);
	assert.equal(parseTimeParam('90s'), 90);
	assert.equal(parseTimeParam('1m30s'), 90);
	assert.equal(parseTimeParam('1h2m3s'), 3723);
	assert.equal(parseTimeParam('soon'), undefined);
	assert.equal(parseTimeParam(''), undefined);
});

test('every kind of YouTube address gives its video, time and playlist', () => {
	assert.deepEqual(parseYouTubeLink(`https://www.youtube.com/watch?v=${ID}&t=1m30s&list=PL1`), {
		videoId: ID,
		time: 90,
		list: 'PL1'
	});
	assert.deepEqual(parseYouTubeLink(`youtu.be/${ID}?t=5`), { videoId: ID, time: 5 });
	assert.deepEqual(parseYouTubeLink(`https://youtube.com/shorts/${ID}`), {
		videoId: ID,
		short: true
	});
	assert.deepEqual(parseYouTubeLink(`m.youtube.com/live/${ID}`), { videoId: ID });
	assert.deepEqual(parseYouTubeLink(`/watch?v=${ID}`), { videoId: ID });
	assert.equal(parseYouTubeLink('cats playing'), null);
	assert.equal(parseYouTubeLink('https://example.com/shorts/abc'), null);
});

test('only this video and its own timestamps seek from a comment', () => {
	const own = `https://www.youtube.com/watch?v=${ID}&t=30`;
	assert.equal(commentTimestamp(own, null, ID), 30);
	assert.equal(commentTimestamp(own, 'jump_to_time', ID), 30);
	assert.equal(commentTimestamp(own, null, 'aaaaaaaaaaa'), null);
	assert.equal(commentTimestamp('https://www.youtube.com/playlist?list=PL1', null, ID), null);
	assert.equal(commentTimestamp('https://shop.example/?product=3', null, ID), null);
});
