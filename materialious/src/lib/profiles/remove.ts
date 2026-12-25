import { eraseProfileDb } from '../dexie';
import { clearCaches } from '../auth';
import { setStorageNamespace } from '../stores/storage';
import { clearChosen, clearProfilePin, profileLocked } from '../newui/state';
import {
	followOtherTabs,
	getActiveProfileId,
	hasSavedCredentials,
	listProfiles,
	loadProfileCredentials,
	removeProfile,
	setActiveProfile
} from './store';
import { GUEST_PROFILE_ID } from './credentialKeys';

/**
 * Forgets a saved profile on this device: its credentials, its settings, its
 * local database and the entry in the list. The account itself is untouched,
 * and so is every other profile.
 *
 * Removing the profile in use hands the device to another saved profile that
 * can still open, or signs it out when none can — the page then reloads, since
 * the stores of the profile that was removed cannot be re-pointed in place.
 */
export async function removeSavedProfile(id: string): Promise<void> {
	if (followOtherTabs()) return;
	const wasActive = getActiveProfileId() === id;

	removeProfile(id);
	clearProfilePin(id);
	await eraseProfileDb(id).catch(() => {
		// A database that cannot be deleted is emptied on its next open.
	});

	if (!wasActive) return;

	clearCaches();

	// Its credentials went with it, so none is in use: on guest, every other profile is read
	// from its own slot, the one the registry just named as active included.
	const fallback = getActiveProfileId();
	setActiveProfile(GUEST_PROFILE_ID);

	// Never a locked one: its PIN has to be entered first, in the picker.
	const next = listProfiles().find(
		(profile) => hasSavedCredentials(profile.id) && !profileLocked(profile.id)
	);
	if (next) {
		loadProfileCredentials(next.id);
		setStorageNamespace(next.id);
	} else {
		clearChosen();
		// A locked sign-in waits on guest for the picker to ask its PIN.
		if (listProfiles().some((profile) => hasSavedCredentials(profile.id))) {
			setStorageNamespace(GUEST_PROFILE_ID);
		} else {
			setActiveProfile(fallback);
		}
	}

	location.reload();
}
