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
