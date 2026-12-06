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

test('profile #1 keeps the keys a single-account install already has', () => {
	const live = { profileId: LEGACY_PROFILE_ID, namespaced: true };
	assert.equal(namespacePrefix(live), '');
	assert.deepEqual(credentialKeys(live), liveCredentialKeys);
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
