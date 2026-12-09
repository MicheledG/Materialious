import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	LEGACY_PROFILE_ID,
	credentialKeys,
	invidiousKey,
	liveCredentialKeys,
	masterKeyKey,
	namespacePrefix,
	tokenKey
} from '../src/lib/profiles/credentialKeys.js';

test('the credential names are the ones the stores have always used', () => {
	assert.equal(masterKeyKey, 'rawMasterKey');
	assert.equal(tokenKey, 'materialiousAuthToken');
	assert.equal(invidiousKey, 'authToken');
});

test('profile #1 is read from the live keys while it is the one in use', () => {
	const live = { profileId: LEGACY_PROFILE_ID, namespaced: false };
	assert.equal(namespacePrefix(live), '');
	assert.deepEqual(credentialKeys(live), liveCredentialKeys);
});

test('profile #1 saves its credentials in a slot of its own, not over the live keys', () => {
	const saved = credentialKeys({ profileId: LEGACY_PROFILE_ID, namespaced: true });
	assert.deepEqual(saved, ['1:rawMasterKey', '1:materialiousAuthToken', '1:authToken']);
	for (const key of saved) assert.ok(!liveCredentialKeys.includes(key));
});

test('without namespacing every profile uses the live keys', () => {
	const shared = { profileId: '6f1c', namespaced: false };
	assert.deepEqual(credentialKeys(shared), liveCredentialKeys);
});

test('another profile keeps the same keys under its own prefix', () => {
	const other = { profileId: '6f1c', namespaced: true };
	assert.equal(namespacePrefix(other), '6f1c:');
	assert.deepEqual(credentialKeys(other), [
		'6f1c:rawMasterKey',
		'6f1c:materialiousAuthToken',
		'6f1c:authToken'
	]);
});
