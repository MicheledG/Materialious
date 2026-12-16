import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { profilesNamespaceKeys } from '../src/lib/stores/storage.js';
import { profileDbName } from '../src/lib/dexie.js';

// The stores cannot be imported here (they need `svelte/store` and the
// browser), so read where they persist and compare with the list of keys the
// profile namespace deletes when a profile is removed.

const libDir = new URL('../src/lib/', import.meta.url).pathname;

function sourceFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return sourceFiles(path);
		return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [path] : [];
	});
}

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

	for (const file of sourceFiles(libDir)) {
		for (const key of persistedKeys(readFileSync(file, 'utf8'))) {
			found.push(key);
			if (deviceKeys.has(key)) continue;
			if (!profilesNamespaceKeys.includes(key))
				missing.push(`${file.slice(libDir.length)}: ${key}`);
		}
	}

	assert.ok(found.length > 50, `expected to find the persisted stores, found ${found.length}`);
	assert.deepEqual(missing, [], 'these keys must be added to profilesNamespaceKeys');
});

test('profile #1 keeps the database name a single-account install has', () => {
	assert.equal(profileDbName('1'), 'materialious');
	assert.equal(profileDbName('other-profile'), 'materialious-other-profile');
});
