import assert from 'node:assert/strict';
import { test } from 'node:test';
import { watchPageVideo } from '../src/lib/player/watchPage.ts';

test('the video of a watch page, under any base path', () => {
	assert.equal(watchPageVideo('/watch/abc123'), 'abc123');
	assert.equal(watchPageVideo('/app/watch/abc123/'), 'abc123');
	assert.equal(watchPageVideo('/subscriptions'), undefined);
});
