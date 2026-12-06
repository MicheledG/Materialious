import { writable, get, type Writable } from 'svelte/store';
import { createStorage } from '../stores/storage';
import { LEGACY_PROFILE_ID, credentialKeys, liveCredentialKeys } from './credentialKeys.js';
import {
	defaultProfileLabel,
	parseProfiles,
	removeProfileById,
	renameProfileById,
	resolveActiveProfileId,
	uniqueProfileLabel,
	upsertProfile,
	type Profile,
	type ProfileDetails,
	type ProfileKind
} from './registry';

// The profile registry lives on the device, not in an account: it must be
// readable before anyone is signed in, so it never goes through a profile
// namespace.
const profilesStorage = createStorage();
const activeProfileStorage = createStorage();
const credentialStorage = createStorage();

const PROFILES_KEY = 'profiles';
const ACTIVE_PROFILE_KEY = 'activeProfile';

export const profilesStore: Writable<Profile[]> = writable(
	parseProfiles(profilesStorage.getValue(PROFILES_KEY))
);
profilesStore.subscribe((profiles) => profilesStorage.setValue(PROFILES_KEY, profiles));

function readActiveProfileId(): string | null {
	const stored = activeProfileStorage.getValue(ACTIVE_PROFILE_KEY);
	return typeof stored === 'string' && stored ? stored : null;
}

export const activeProfileIdStore: Writable<string | null> = writable(readActiveProfileId());
activeProfileIdStore.subscribe((id) => activeProfileStorage.setValue(ACTIVE_PROFILE_KEY, id));

function newProfileId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}

	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function listProfiles(): Profile[] {
	return get(profilesStore);
}

export function addProfile(
	kind: ProfileKind,
	details: Omit<ProfileDetails, 'label'> & { label?: string },
	now = Date.now()
): Profile {
	const profiles = get(profilesStore);
	const label = uniqueProfileLabel(
		profiles,
		details.label?.trim() || details.username?.trim() || defaultProfileLabel
	);

	const result = upsertProfile(profiles, newProfileId(), kind, { ...details, label }, now);
	profilesStore.set(result.profiles);

	return result.profiles.find((profile) => profile.id === result.id) as Profile;
}

export function removeProfile(id: string): void {
	profilesStore.set(removeProfileById(get(profilesStore), id));
	eraseProfileCredentials(id);

	if (get(activeProfileIdStore) === id) {
		activeProfileIdStore.set(resolveActiveProfileId(get(profilesStore), null));
	}
}

export function renameProfile(id: string, label: string): void {
	profilesStore.set(renameProfileById(get(profilesStore), id, label));
}

/**
 * The profile the app is signed in as. Until an explicit choice is made,
 * that is profile #1: the single account an install has always had.
 */
export function getActiveProfileId(): string {
	return get(activeProfileIdStore) ?? LEGACY_PROFILE_ID;
}

export function setActiveProfile(id: string): void {
	activeProfileIdStore.set(id);
}

/**
 * True once profiles keep separate credentials. Off in this release: the
 * switcher that makes more than one profile usable is not here yet, and until
 * it is, opening a second slot would only duplicate the same session.
 */
export const namespacingEnabled = false;

/**
 * The active profile's credentials always live in the live keys
 * (`rawMasterKey`, `materialiousAuthToken`, `authToken`), which is where
 * every install has them and where the credential stores read them. Only the
 * profile that was switched away from has a copy in its own slot, written by
 * `persistActiveCredentials()`.
 */
export function profileCredentialSlots(profileId: string): string[] {
	if (profileId === getActiveProfileId()) return liveCredentialKeys;

	return credentialKeys({ profileId, namespaced: true });
}

/** Saves the active profile's credentials in its own slot, before another takes over. */
export function persistActiveCredentials(): void {
	if (!namespacingEnabled) return;

	const saved = credentialKeys({ profileId: getActiveProfileId(), namespaced: true });
	liveCredentialKeys.forEach((liveKey, index) => {
		const value = credentialStorage.getValue(liveKey);
		if (value === undefined || value === null) {
			credentialStorage.deleteValue(saved[index]);
			return;
		}
		credentialStorage.setValue(saved[index], value);
	});
}

/** Loads a profile's saved credentials into the live keys, clearing the ones it lacks. */
export function loadProfileCredentials(profileId: string): void {
	if (!namespacingEnabled) return;

	const source = profileCredentialSlots(profileId);
	liveCredentialKeys.forEach((liveKey, index) => {
		const value = credentialStorage.getValue(source[index]);
		if (value === undefined || value === null) {
			credentialStorage.deleteValue(liveKey);
			return;
		}
		credentialStorage.setValue(liveKey, value);
	});
}

/** Erases the credentials saved for a profile that is being removed. */
export function eraseProfileCredentials(profileId: string): void {
	if (profileId === getActiveProfileId()) {
		liveCredentialKeys.forEach((key) => credentialStorage.deleteValue(key));
		return;
	}

	for (const key of credentialKeys({ profileId, namespaced: true })) {
		credentialStorage.deleteValue(key);
	}
}

/**
 * Removes the account that was just signed out of from the saved profiles, so
 * the registry never keeps an entry without credentials. The live keys are
 * already cleared by then, so their saved copy is cleared too.
 */
export function forgetActiveProfile(): void {
	const profileId = getActiveProfileId();

	if (profileId !== LEGACY_PROFILE_ID) {
		eraseProfileCredentials(profileId);
	}

	profilesStore.set(removeProfileById(get(profilesStore), profileId));
	activeProfileIdStore.set(null);
}
