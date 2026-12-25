import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serialize } from '@macfja/serializer';

// A page of its own per import: the namespace is read once, when `storage.ts` loads.
const data = new Map<string, string>();
const localStorage = {
	getItem: (key: string) => data.get(key) ?? null,
	setItem: (key: string, value: string) => void data.set(key, value),
	removeItem: (key: string) => void data.delete(key)
};
Object.assign(globalThis, { window: { localStorage, addEventListener: () => {} } });
Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true });

test('a page reads and writes the keys of the profile active when it loaded', async () => {
	data.set('activeProfile', serialize('bea'));
	const page = await import(`../src/lib/stores/storage.ts?${'bea'}`);
	const stores = page.createStorage();

	stores.setValue('searchHistory', ['risotto']);
	stores.setValue('rawMasterKey', 'live');
	stores.setValue('materialiousBackendUrl', 'https://backend.example');
	assert.ok(data.has('bea:searchHistory'));
	assert.ok(!data.has('searchHistory'));
	assert.ok(data.has('rawMasterKey'));
	assert.ok(data.has('materialiousBackendUrl'));

	// Another profile takes over: this page keeps its keys and asks for a new one.
	data.set('activeProfile', serialize('1'));
	stores.setValue('themeColor', '#00ff00');
	assert.ok(data.has('bea:themeColor'));
	assert.equal(page.isStorageNamespaceStale('1'), true);
	assert.equal(page.isStorageNamespaceStale('bea'), false);

	page.eraseProfileStorage('bea');
	assert.ok(!data.has('bea:searchHistory'));
	assert.ok(data.has('rawMasterKey'));
});

test('#1 never reads the names a tab of a build from before still writes', async () => {
	data.clear();
	data.set('profileNamespaces', serialize(true));
	data.set('feedProfile', serialize('written by the old tab'));
	const page = await import(`../src/lib/stores/storage.ts?${'one'}`);
	const stores = page.createStorage();

	assert.equal(stores.getValue('feedProfile'), null);
	stores.setValue('searchHistory', ['risotto']);
	stores.setValue('themeColor', '#ff0000');
	assert.ok(data.has('1:searchHistory'));
	assert.ok(data.has('themeColor'));
});

test("the instance's defaults are applied once to each profile", async () => {
	data.clear();
	data.set('profileNamespaces', serialize(true));
	data.set('initialLoadState', '0');
	data.set('activeProfile', serialize('bea'));
	const page = await import(`../src/lib/stores/storage.ts?${'defaults'}`);

	assert.equal(await page.consumeInitialLoadState(), true);
	assert.equal(await page.consumeInitialLoadState(), false);
	assert.ok(data.has('bea:initialLoadState'));
});

test('another account in a namespace finds nothing learned, in storage or in the page', async () => {
	data.clear();
	const page = await import(`../src/lib/stores/storage.ts?${'claim'}`);
	let resets = 0;
	page.onPersonalDataErased(() => resets++);

	page.claimPersonalData('1', 'anna');
	data.set('1:searchHistory', serialize(['risotto']));
	page.claimPersonalData('1', 'anna', 'bea');
	assert.ok(data.has('1:searchHistory'));
	assert.equal(resets, 0);

	page.claimPersonalData('1', 'bea');
	assert.ok(!data.has('1:searchHistory'));
	assert.equal(resets, 1);

	// Another profile's namespace: what this page holds is not its.
	page.claimPersonalData('2', 'cleo', 'dora');
	assert.equal(resets, 1);
});

test('a write with storage full does not stop whoever made it', async () => {
	data.clear();
	data.set('profileNamespaces', serialize(true));
	const page = await import(`../src/lib/stores/storage.ts?${'full'}`);
	const stores = page.createStorage();
	const set = localStorage.setItem;
	localStorage.setItem = () => {
		throw new DOMException('full', 'QuotaExceededError');
	};
	try {
		assert.doesNotThrow(() => stores.setValue('searchHistory', []));
		assert.doesNotThrow(() => page.createGlobalStorage().setValue('activeProfile', null));
	} finally {
		localStorage.setItem = set;
	}
});
