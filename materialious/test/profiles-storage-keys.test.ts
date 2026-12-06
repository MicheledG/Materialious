import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { profilesNamespaceKeys } from '../src/lib/stores/storage.js';
import { profileDbName } from '../src/lib/dexie.js';

// The stores cannot be imported here (they need `svelte/store` and the
// browser), so read where they persist and compare with the list of keys the
// profile namespace deletes when a profile is removed.

const storesDir = new URL('../src/lib/stores/', import.meta.url).pathname;

// What belongs to the device rather than to an account: which server to talk
// to, transport capabilities, updates. These keep one storage across profiles.
const deviceKeys = new Set([
	'materialiousBackendUrl',
	'disableSettingsSync',
	'allowInsecureRequests',
	'customTitleBar',
	'androidUseNativeShare',
	'disableUpdateChecks'
]);

function persistedKeys(source: string): string[] {
	// One `persist(<default, possibly multi-line>, createStorage(), '<key>')`.
	return [...source.matchAll(/persist\(\s*[\s\S]*?createStorage\(\),\s*'([^']+)'\s*\)/g)].map(
		(match) => match[1]
	);
}

test('the profile namespace covers every per-account key the stores persist', () => {
	const missing: string[] = [];
	const found: string[] = [];

	for (const file of readdirSync(storesDir)) {
		if (!file.endsWith('.ts')) continue;

		for (const key of persistedKeys(readFileSync(join(storesDir, file), 'utf8'))) {
			found.push(key);
			if (deviceKeys.has(key)) continue;
			if (!profilesNamespaceKeys.includes(key)) missing.push(`${file}: ${key}`);
		}
	}

	assert.ok(found.length > 50, `expected to find the persisted stores, found ${found.length}`);
	assert.deepEqual(missing, [], 'these keys must be added to profilesNamespaceKeys');
});

test('profile #1 keeps the database name a single-account install has', () => {
	assert.equal(profileDbName('1'), 'materialious');
	assert.equal(profileDbName('other-profile'), 'materialious-other-profile');
});
