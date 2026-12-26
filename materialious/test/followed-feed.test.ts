import assert from 'node:assert/strict';
import test from 'node:test';
import { followedOnly, shareInFlight } from '../src/lib/followedFeed.ts';

const videos = [{ authorId: 'a' }, { authorId: 'b' }];

test('a channel unfollowed elsewhere leaves the feed', async () => {
	const follows = Promise.resolve([{ channelId: 'a' }]);
	assert.deepEqual(await followedOnly(videos, follows), [{ authorId: 'a' }]);
	assert.deepEqual(await followedOnly(videos, Promise.resolve([])), []);
});

test('a failed or slow read shows the cache as it is', async () => {
	assert.deepEqual(await followedOnly(videos, Promise.reject(new Error('offline'))), videos);
	assert.deepEqual(await followedOnly(videos, new Promise(() => {}), 5), videos);
});

test('reads asked together are one request, a later one is another', async () => {
	let asked = 0;
	const read = shareInFlight(async () => ++asked);
	assert.deepEqual(await Promise.all([read(), read()]), [1, 1]);
	assert.equal(await read(), 2);
});
