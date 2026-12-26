import assert from 'node:assert/strict';
import test from 'node:test';
import { createListsReader, setMembership } from '../src/lib/listsReader.ts';

function setup() {
	const server = { lists: ['old'], down: false, otherDown: false, asked: 0 };
	let cache: string[] | null = null;
	const reader = createListsReader<string>({
		cached: () => cache,
		keep: (lists) => (cache = lists),
		sources: () => {
			server.asked++;
			const main = server.down
				? Promise.reject(new Error('offline'))
				: Promise.resolve([...server.lists]);
			return server.otherDown ? [main, Promise.reject(new Error('other'))] : [main];
		},
		version: () => 0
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

test('a fresh read fails when a source does, and leaves the cache', async () => {
	const { server, reader, cache } = setup();
	await reader.read();
	server.down = true;
	await assert.rejects(reader.read({}, true), /offline/);
	server.down = false;
	server.otherDown = true;
	await assert.rejects(reader.read({}, true), /other/);
	assert.deepEqual(cache(), ['old']);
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
