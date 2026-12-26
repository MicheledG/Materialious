import assert from 'node:assert/strict';
import test from 'node:test';
import { joined, nextChannelPage } from '../src/lib/channelPaging.ts';
import { withoutRepeats } from '../src/lib/shorts/shelf.ts';

const video = (id: string) => ({ videoId: id }) as never;

test('a page is asked for with the marker of the list, which moves on', async () => {
	const asked: unknown[] = [];
	const list = { videos: [video('a')], continuation: 'two' };
	const page = await nextChannelPage(
		list,
		'UC1',
		{ type: 'shorts', sortBy: 'popular' },
		async (id, options) => {
			asked.push([id, options]);
			return { videos: [video('b')], continuation: 'three' };
		}
	);
	assert.deepEqual(asked, [['UC1', { type: 'shorts', sortBy: 'popular', continuation: 'two' }]]);
	assert.equal(page.ended, false);
	assert.equal(list.continuation, 'three');
});

test('the list ends when no marker follows, or the same one again', async () => {
	const last = { videos: [], continuation: 'x' };
	assert.equal((await nextChannelPage(last, 'UC1', {}, async () => ({ videos: [] }))).ended, true);
	const stuck = { videos: [], continuation: 'x' };
	assert.equal(
		(await nextChannelPage(stuck, 'UC1', {}, async () => ({ videos: [], continuation: 'x' })))
			.ended,
		true
	);
	const none = await nextChannelPage({ videos: [] }, 'UC1', {}, async () => assert.fail('asked'));
	assert.deepEqual(none, { ended: true });
});

test('a list with its own way on uses it', async () => {
	const list = { videos: [], getContinuation: async () => ({ videos: [video('b')] }) };
	const page = await nextChannelPage(list, 'UC1', {}, async () => assert.fail('asked'));
	assert.equal(page.ended, true);
	assert.equal((page.more as { videos: unknown[] }).videos.length, 1);
});

test('a clip that a later page brings again is listed once', () => {
	const ids = withoutRepeats([{ videoId: 'a' }, { videoId: 'b' }, { videoId: 'a' }]).map(
		(v) => v.videoId
	);
	assert.deepEqual(ids, ['a', 'b']);
});

test('a list that has ended keeps no marker, so coming back to it asks for nothing', async () => {
	const list = {
		videos: [],
		continuation: 'logicalPlaceholder',
		getContinuation: async () => ({ videos: [video('b')] })
	};
	await nextChannelPage(list, 'UC1', {}, async () => assert.fail('asked'));
	const again = await nextChannelPage(list, 'UC1', {}, async () => assert.fail('asked'));
	assert.deepEqual(again, { ended: true });
});

test('the same page arriving twice is added once', () => {
	const id = (item: { videoId: string }) => item.videoId;
	const once = joined([{ videoId: 'a' }], [{ videoId: 'b' }, { videoId: 'b' }], id);
	assert.deepEqual(joined(once, [{ videoId: 'b' }], id).map(id), ['a', 'b']);
});
