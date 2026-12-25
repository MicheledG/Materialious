import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deserialize, serialize } from '@macfja/serializer';

import {
	MIGRATION_KEY,
	migrateProfileStorage,
	readActiveProfileId
} from '../src/lib/profiles/namespaces.js';
import { profilesNamespaceKeys } from '../src/lib/stores/storage.js';

const profile = (id: string) => ({
	id,
	kind: 'materialious',
	label: id,
	username: id,
	backendUrl: 'https://backend.example',
	addedAt: 1
});

/** An install made before: everything unprefixed, whoever wrote it. */
const before = (ids: string[], active?: string) => ({
	profiles: serialize(ids.map(profile)),
	...(active ? { activeProfile: serialize(active) } : {}),
	rawMasterKey: serialize('live-key'),
	materialiousAuthToken: serialize('live-token'),
	materialiousBackendUrl: serialize('https://backend.example'),
	backendInUse: serialize('yt'),
	themeColor: serialize('#ff0000'),
	feedProfile: serialize({ taste: 1 }),
	feedSeen: serialize({ a: 1 }),
	uploadsSeen: serialize({ b: 1 }),
	channelLatest: serialize({ c: 1 }),
	searchHistory: serialize(['risotto'])
});
const personal = ['feedProfile', 'feedSeen', 'uploadsSeen', 'channelLatest', 'searchHistory'];

/** `failAt`: the write or removal that throws, as a reload in the middle would stop there. */
function storage(entries: Record<string, string>, failAt = Infinity) {
	const data = new Map(Object.entries(entries));
	let changes = 0;
	const change = () => {
		if (++changes === failAt) throw new Error('interrupted');
	};
	return {
		data,
		resume: () => (failAt = Infinity),
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => {
			change();
			data.set(key, value);
		},
		removeItem: (key: string) => {
			change();
			data.delete(key);
		}
	};
}

const run = (entries: Record<string, string>) => {
	const device = storage(entries);
	migrateProfileStorage(device, profilesNamespaceKeys);
	return device.data;
};
const unmarked = (data: Map<string, string>) => {
	const copy = Object.fromEntries(data);
	delete copy[MIGRATION_KEY];
	return copy;
};

test('one saved profile #1, or none: nothing changes', () => {
	for (const ids of [['1'], []]) {
		assert.deepEqual(unmarked(run(before(ids))), before(ids));
	}
});

test('the only profile, not #1, keeps its settings and what it learned', () => {
	for (const active of ['bea', undefined]) {
		const data = run(before(['bea'], active));
		for (const key of ['themeColor', ...personal]) {
			assert.equal(data.get(`bea:${key}`), before(['bea'])[key as 'themeColor'], key);
		}
		// The credentials and the server stay where they are.
		assert.equal(data.get('rawMasterKey'), serialize('live-key'));
		assert.equal(data.get('materialiousBackendUrl'), serialize('https://backend.example'));
		assert.ok(!data.has('bea:rawMasterKey'));
		assert.ok(!data.has('bea:backendInUse'));
	}
});

test('several profiles: the active one keeps the settings, nobody gets what was learned', () => {
	for (const active of ['1', 'bea']) {
		const data = run({ ...before(['1', 'bea'], active), 'bea:feedProfile': serialize('stale') });
		assert.equal(data.get('themeColor'), serialize('#ff0000'));
		assert.equal(data.get('bea:themeColor'), active === 'bea' ? serialize('#ff0000') : undefined);
		for (const key of personal) {
			assert.ok(!data.has(key), key);
			assert.ok(!data.has(`bea:${key}`), `bea:${key}`);
		}
		assert.equal(data.get('rawMasterKey'), serialize('live-key'));
		assert.equal(data.get('materialiousAuthToken'), serialize('live-token'));
	}
});

test('it runs once', () => {
	const device = storage(before(['1', 'bea'], 'bea'));
	migrateProfileStorage(device, profilesNamespaceKeys);
	device.data.set('searchHistory', serialize(['later']));
	migrateProfileStorage(device, profilesNamespaceKeys);
	assert.deepEqual(deserialize(device.data.get('searchHistory')!), ['later']);
});

test('interrupted at any write, it ends the same', () => {
	for (const entries of [before(['bea'], 'bea'), before(['1', 'bea'], 'bea')]) {
		const whole = run(entries);
		for (let failAt = 1; failAt < 40; failAt++) {
			const device = storage(entries, failAt);
			try {
				migrateProfileStorage(device, profilesNamespaceKeys);
			} catch {
				device.resume();
				migrateProfileStorage(device, profilesNamespaceKeys);
			}
			assert.deepEqual(Object.fromEntries(device.data), Object.fromEntries(whole), `${failAt}`);
		}
	}
});

test('the active profile is #1 until another is chosen', () => {
	assert.equal(readActiveProfileId(storage({})), '1');
	assert.equal(readActiveProfileId(storage({ activeProfile: serialize(null) })), '1');
	assert.equal(readActiveProfileId(storage({ activeProfile: serialize('bea') })), 'bea');
});
