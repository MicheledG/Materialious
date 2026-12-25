import { resolve } from '$app/paths';
import { addOrUpdateKeyValue } from '#lib/api/backend/keyvalue';
import { isMaterialiousAccountActive } from '#lib/backend';
import { invidiousAuthStore } from '#lib/store';
import {
	finishAddingAccount,
	openSignedIn,
	placeSignedInCredential,
	registerSignedInProfile
} from '#lib/auth';
import { isStorageNamespaceStale } from '#lib/stores/storage';
import { getActiveProfileId } from '#lib/profiles/store';
import { invidiousKey } from '#lib/profiles/credentialKeys';
import { redirect } from '@sveltejs/kit';

export async function load({ url }) {
	const username = url.searchParams.get('username');
	const token = url.searchParams.get('token');

	if (username && token) {
		const authToken = {
			username: username,
			token: token
		};
		invidiousAuthStore.set(authToken);
		// An "Add account" sign-in keeps this new session in the reserved
		// profile's slot, then makes it the account in use; a plain one writes
		// to the live keys, as it always has.
		placeSignedInCredential(invidiousKey, authToken);
		finishAddingAccount();
		if (isMaterialiousAccountActive()) {
			await addOrUpdateKeyValue('authToken', JSON.stringify(authToken));
		}
		registerSignedInProfile();
		if (isStorageNamespaceStale(getActiveProfileId())) {
			await openSignedIn(resolve('/(app)'));
			return;
		}
	}

	throw redirect(302, resolve('/(app)'));
}
