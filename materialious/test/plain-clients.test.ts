// Run with: node --test test/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	DEFAULT_PLAIN_CLIENTS,
	parsePlainClients,
	PlainClientRegistry,
	PlainClientsError
} from '../src/lib/server/youtube/plainClients.ts';

const custom = [
	{ name: 'TEST_A', id: 7, userAgent: 'ua-a', context: { clientVersion: '9.9' } },
	{ name: 'TEST_B', id: 8, userAgent: 'ua-b', context: { clientVersion: '1.0', osName: 'x' } }
];

test('the defaults are VISIONOS then IOS_PRODUCER', () => {
	assert.deepEqual(
		DEFAULT_PLAIN_CLIENTS.map((client) => [client.name, client.id]),
		[
			['VISIONOS', 101],
			['IOS_PRODUCER', 92]
		]
	);
});

test('a list, or an object with a clients list, parses and keeps its order', () => {
	assert.deepEqual(parsePlainClients(custom).map((c) => c.name), ['TEST_A', 'TEST_B']);
	assert.deepEqual(parsePlainClients({ clients: custom }).map((c) => c.name), ['TEST_A', 'TEST_B']);
});

test('a disabled client is left out and a list with none left is refused', () => {
	assert.deepEqual(
		parsePlainClients([{ ...custom[0], enabled: false }, custom[1]]).map((c) => c.name),
		['TEST_B']
	);
	assert.throws(() => parsePlainClients([{ ...custom[0], enabled: false }]), PlainClientsError);
});

test('an entry missing a field is refused, naming the client', () => {
	assert.throws(() => parsePlainClients([{ ...custom[0], id: 'x' }]), /TEST_A.*id/);
	assert.throws(() => parsePlainClients([{ ...custom[0], userAgent: '' }]), /userAgent/);
	assert.throws(() => parsePlainClients([{ ...custom[0], context: {} }]), /clientVersion/);
	assert.throws(() => parsePlainClients('nope'), PlainClientsError);
});

test('with no override the registry answers the defaults', () => {
	const registry = new PlainClientRegistry({ env: {}, readFile: () => assert.fail('no file') });
	assert.equal(registry.get(), DEFAULT_PLAIN_CLIENTS);
});

test('the file is re-read when it changes, not before', () => {
	let text = JSON.stringify(custom);
	let mtimeMs = 1;
	let reads = 0;
	const registry = new PlainClientRegistry({
		env: { PLAIN_CLIENTS_FILE: '/x/clients.json' },
		readFile: () => {
			reads++;
			return { text, mtimeMs };
		}
	});
	assert.deepEqual(registry.get().map((c) => c.name), ['TEST_A', 'TEST_B']);
	registry.get();
	assert.equal(reads, 2); // read each time, parsed once
	text = JSON.stringify([custom[1]]);
	assert.deepEqual(registry.get().map((c) => c.name), ['TEST_A', 'TEST_B']);
	mtimeMs = 2;
	assert.deepEqual(registry.get().map((c) => c.name), ['TEST_B']);
});

test('a broken file keeps the last good list and says why', () => {
	const logs: string[] = [];
	let text = JSON.stringify(custom);
	let mtimeMs = 1;
	const registry = new PlainClientRegistry({
		env: { PLAIN_CLIENTS_FILE: '/x' },
		readFile: () => ({ text, mtimeMs }),
		log: (m) => logs.push(m)
	});
	registry.get();
	text = '{not json';
	mtimeMs = 2;
	assert.deepEqual(registry.get().map((c) => c.name), ['TEST_A', 'TEST_B']);
	assert.match(logs.at(-1)!, /rejected/);
});

test('an unreadable file leaves the defaults in force', () => {
	const registry = new PlainClientRegistry({
		env: { PLAIN_CLIENTS_FILE: '/missing' },
		readFile: () => {
			throw new Error('ENOENT');
		}
	});
	assert.equal(registry.get(), DEFAULT_PLAIN_CLIENTS);
});

test('inline JSON is used when no file is named', () => {
	const registry = new PlainClientRegistry({
		env: { PLAIN_CLIENTS_JSON: JSON.stringify([custom[1]]) },
		readFile: () => assert.fail('no file')
	});
	assert.deepEqual(registry.get().map((c) => c.name), ['TEST_B']);
});
