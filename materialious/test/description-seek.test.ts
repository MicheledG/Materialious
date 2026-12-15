import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clockSeconds, seekableDescription } from '../src/lib/descriptionSeek.ts';

test('clockSeconds reads m:ss and h:mm:ss only', () => {
	assert.equal(clockSeconds('1:05'), 65);
	assert.equal(clockSeconds('1:02:03'), 3723);
	assert.equal(clockSeconds('12'), null);
	assert.equal(clockSeconds('1:99'), null);
});

test('bare times in the text become seek links', () => {
	const out = seekableDescription('0:00 Intro\n2:10 Salt\n1:02:03 End', 'abc', 4000);
	assert.match(out, /<a href="#t=0" data-seek="0" class="link">0:00<\/a> Intro/);
	assert.match(out, /data-seek="130"[^>]*>2:10<\/a> Salt/);
	assert.match(out, /data-seek="3723"[^>]*>1:02:03<\/a> End/);
});

test('a time past the end of the video stays text', () => {
	assert.equal(seekableDescription('at 10:30 PM', 'abc', 300), 'at 10:30 PM');
});

test('Invidious jump links and watch links of the same video are rewritten', () => {
	const jump =
		'<a href="javascript:void(0)" data-onclick="jump_to_time" data-jump-time="95">1:35</a> Part';
	assert.equal(
		seekableDescription(jump, 'abc', 600),
		'<a href="#t=95" data-seek="95" class="link">1:35</a> Part'
	);
	const watch = '<a href="https://www.youtube.com/watch?v=abc&amp;t=1m5s">1:05</a>';
	assert.match(seekableDescription(watch, 'abc', 600), /data-seek="65"/);
	const other = '<a href="https://www.youtube.com/watch?v=zzz&t=30">1:05</a>';
	assert.equal(seekableDescription(other, 'abc', 600), other);
});

test('text inside any other link and clock-like numbers are left alone', () => {
	const html = '<a href="https://x.test">see 1:05 here</a> and 1:05:30:15 and v1.2:33';
	assert.equal(seekableDescription(html, 'abc', 6000), html);
});
