import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countLine, countText, countValue } from '../src/lib/countText.ts';

const text = (viewCountText: string) => countText({ viewCountText });
const t = (key: string, options?: Record<string, unknown>) =>
	options ? `${key} ${options.n}` : key;

test('a count text gives its kind and its number', () => {
	assert.deepEqual(text('81K views'), { kind: 'views', value: 81_000 });
	assert.deepEqual(text('1.2K watching'), { kind: 'watching', value: 1200 });
	assert.deepEqual(text('3 waiting'), { kind: 'waiting', value: 3 });
	assert.deepEqual(text('No views'), { kind: 'none', value: 0 });
	assert.deepEqual(text('1.2M'), { kind: 'views', value: 1_200_000 });
	assert.deepEqual(text('1,234 views'), { kind: 'views', value: 1234 });
	assert.equal(text('Members only'), undefined);
	assert.equal(countValue('1.26M'), 1_260_000);
	assert.equal(countValue('1.26M subscribers'), undefined);
});

test('without a text the number counts, and an unknown 0 says nothing', () => {
	assert.deepEqual(countText({ viewCount: 119800 }), { kind: 'views', value: 119800 });
	assert.equal(countText({ viewCount: 0, viewCountText: '' }), undefined);
	assert.equal(countText({}), undefined);
});

test('a card line is worded, bare, or left as the server wrote it', () => {
	assert.equal(countLine({ viewCountText: '81K views' }, t), 'tv.viewCount 81K');
	assert.equal(countLine({ viewCountText: '1 view' }, t), 'newUi.oneView');
	assert.equal(countLine({ viewCountText: '81K watching' }, t, true), '81K');
	assert.equal(countLine({ viewCountText: 'Members only' }, t), 'Members only');
});

test('a bare count of a live is who is watching', () => {
	assert.equal(countText({ liveNow: true, viewCountText: '1.2K' })?.kind, 'watching');
	assert.equal(countText({ liveNow: true, viewCount: 300 })?.kind, 'watching');
});
