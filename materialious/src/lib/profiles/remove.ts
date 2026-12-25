import { eraseProfileDb } from '../dexie';
import { clearCaches } from '../auth';
import { setStorageNamespace } from '../stores/storage';
import { clearChosen, clearProfilePin, profileLocked } from '../newui/state';
import {
	getActiveProfileId,
	hasSavedCredentials,
	listProfiles,
	loadProfileCredentials,
	removeProfile
} from './store';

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
	const wasActive = getActiveProfileId() === id;

	removeProfile(id);
	clearProfilePin(id);
	await eraseProfileDb(id).catch(() => {
		// A database that cannot be deleted is emptied on its next open.
	});

	if (!wasActive) return;

	clearCaches();

	// Never a locked one: its PIN has to be entered first, in the picker.
	const next = listProfiles().find(
		(profile) => hasSavedCredentials(profile.id) && !profileLocked(profile.id)
	);
	if (next) {
		loadProfileCredentials(next.id);
		setStorageNamespace(next.id);
	} else {
		clearChosen();
	}

	location.reload();
}
