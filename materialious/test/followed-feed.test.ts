import assert from 'node:assert/strict';
import test from 'node:test';
import { createFollows } from '../src/lib/followedFeed.ts';

const videos = [{ authorId: 'a' }, { authorId: 'b' }];
const only = (...ids: string[]) => ids.map((authorId) => ({ authorId }));

function setup(...ids: string[]) {
	const server = { ids, down: false, hangs: false, asked: 0, time: 0 };
	const follows = createFollows(
		async () => {
			server.asked++;
			if (server.down) throw new Error('offline');
			if (server.hangs) await new Promise(() => {});
			return server.ids.map((channelId) => ({ channelId }));
		},
		() => server.time,
		5
	);
	return { server, follows };
}

test('a channel unfollowed elsewhere leaves the feed', async () => {
	const { server, follows } = setup('a', 'b');
	assert.deepEqual(await follows.only(videos), videos);
	server.ids = ['a'];
	server.time = 60_000;
	assert.deepEqual(await follows.only(videos), only('a'));
	server.ids = [];
	server.time = 120_000;
	assert.deepEqual(await follows.only(videos), []);
});

test('a failed or slow read goes by the last list, or shows the cache as it is', async () => {
	const { server, follows } = setup('a');
	server.down = true;
	assert.deepEqual(await follows.only(videos), videos);
	server.down = false;
	assert.deepEqual(await follows.only(videos), only('a'));
	server.hangs = true;
	server.time = 60_000;
	assert.deepEqual(await follows.only(videos), only('a'));
});

test('the pages of a screen go by one answer', async () => {
	const { server, follows } = setup('a');
	await Promise.all([follows.only(videos), follows.only(videos), follows.read()]);
	await follows.only(videos);
	assert.equal(server.asked, 1);
});

test('a channel followed here shows before the list has it', async () => {
	const { server, follows } = setup('a');
	await follows.only(videos);
	follows.followed('b');
	assert.deepEqual(await follows.only(videos), videos);
	server.down = true;
	server.time = 60_000;
	assert.deepEqual(await follows.only(videos), videos);
	follows.unfollowed('b');
	assert.deepEqual(await follows.only(videos), only('a'));
});
