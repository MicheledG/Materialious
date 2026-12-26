import assert from 'node:assert/strict';
import test from 'node:test';
import { createListsReader, setMembership } from '../src/lib/listsReader.ts';

function setup() {
	const server = {
		lists: ['old'],
		other: [] as string[],
		down: false,
		hangs: false,
		otherDown: false,
		asked: 0
	};
	let cache: string[] | null = null;
	const reader = createListsReader<string>({
		cached: () => cache,
		keep: (lists) => (cache = lists),
		sources: () => {
			server.asked++;
			const main = server.hangs
				? new Promise<string[]>(() => {})
				: server.down
					? Promise.reject(new Error('offline'))
					: Promise.resolve([...server.lists]);
			return [
				main,
				server.otherDown ? Promise.reject(new Error('other')) : Promise.resolve(server.other)
			];
		},
		version: () => 0,
		account: () => 'one',
		waitMs: 5
	});
	return { server, reader, cache: () => cache };
}

test('a fresh read sees what another device changed, and keeps it', async () => {
	const { server, reader, cache } = setup();
	await reader.read();
	server.lists = ['new'];
	assert.deepEqual(await reader.read(), ['old']);
	assert.deepEqual(await reader.read({}, true), ['new']);
	assert.deepEqual(cache(), ['new']);
});

test('a fresh read fails when no source answers, and leaves the cache', async () => {
	const { server, reader, cache } = setup();
	await reader.read();
	server.down = server.otherDown = true;
	await assert.rejects(reader.read({}, true), /offline/);
	assert.deepEqual(cache(), ['old']);
});

test('a source that is down stands with its last lists, or fails a fresh read', async () => {
	const { server, reader } = setup();
	server.otherDown = true;
	await assert.rejects(reader.read({}, true), /other/);
	server.otherDown = false;
	server.other = ['theirs'];
	await reader.read({}, true);
	server.lists = ['new'];
	server.otherDown = true;
	assert.deepEqual(await reader.read({}, true), ['new', 'theirs']);
});

test('reads asked together are one request', async () => {
	const { server, reader } = setup();
	await Promise.all([reader.read(), reader.read()]);
	assert.equal(server.asked, 1);
});

test('after expiring the lists are read once more, or shown as they were', async () => {
	const { server, reader } = setup();
	await reader.read();
	server.down = true;
	reader.expire();
	assert.deepEqual(await reader.read(), ['old']);
	server.down = false;
	server.lists = ['new'];
	assert.deepEqual(await reader.read(), ['new']);
	await reader.read();
	assert.equal(server.asked, 3);
});

test('asking for a video to be in a list never takes it out, and the reverse', async () => {
	const log: string[] = [];
	const add = async () => void log.push('add');
	const remove = async (entry: string) => void log.push(`remove ${entry}`);
	await setMembership(true, ['x'], add, remove);
	await setMembership(false, [], add, remove);
	assert.deepEqual(log, []);
	await setMembership(true, [], add, remove);
	await setMembership(false, ['x', 'y'], add, remove);
	assert.deepEqual(log, ['add', 'remove x', 'remove y']);
});

test('known lists stand in for a request that hangs', async () => {
	const { server, reader } = setup();
	await reader.read();
	server.hangs = true;
	reader.expire();
	assert.deepEqual(await reader.read(), ['old']);
	server.hangs = false;
	server.lists = ['new'];
	assert.deepEqual(await reader.read(), ['new']);
});
