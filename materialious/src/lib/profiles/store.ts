import { writable, get, type Writable } from 'svelte/store';
import {
	claimPersonalData,
	createGlobalStorage,
	erasePersonalData,
	eraseProfileStorage
} from '../stores/storage';
import {
	GUEST_PROFILE_ID,
	LEGACY_PROFILE_ID,
	credentialKeys,
	liveCredentialKeys
} from './credentialKeys.js';
import { allocateProfileId, makeProfileId } from './pending.js';
import {
	accountKey,
	defaultProfileLabel,
	mergeDuplicateProfiles,
	parseProfiles,
	refreshProfileById,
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
const profilesStorage = createGlobalStorage();
const activeProfileStorage = createGlobalStorage();
const credentialStorage = createGlobalStorage();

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

// The active profile as this tab last wrote it, to tell when another tab switched.
let knownActive: string | null = null;
const storedActive = () => globalThis.localStorage?.getItem(ACTIVE_PROFILE_KEY) ?? null;
activeProfileIdStore.subscribe((id) => {
	activeProfileStorage.setValue(ACTIVE_PROFILE_KEY, id);
	knownActive = storedActive();
});

/**
 * Tabs share the live credentials but each holds the active profile and the
 * list in memory. Takes over the list another tab saved and, when that tab
 * switched profile, reloads this one and returns true: whatever was about to
 * happen here would file the other account under the wrong profile.
 */
export function followOtherTabs(): boolean {
	if (storedActive() !== knownActive) {
		location.reload();
		return true;
	}

	// Native storage reads asynchronously and has no other tabs.
	const stored = profilesStorage.getValue(PROFILES_KEY);
	if (stored) profilesStore.set(parseProfiles(stored));
	return false;
}

globalThis.window?.addEventListener('storage', (event) => {
	if (event.key === ACTIVE_PROFILE_KEY || event.key === PROFILES_KEY) followOtherTabs();
});

export function listProfiles(): Profile[] {
	return get(profilesStore);
}

/** Reads a profile's credential from its slot: the live keys for the active profile. */
export function credentialValue(profileId: string, key: string): unknown {
	const index = liveCredentialKeys.indexOf(key);
	if (index < 0) return undefined;

	return credentialStorage.getValue(profileCredentialSlots(profileId)[index]);
}

/**
 * Saves a credential in a profile's own slot, whether or not that profile is
 * the active one. The live keys belong to whatever account is signed in now,
 * so a profile being added — whose slot is the only place its credentials may
 * go until it takes over — needs this instead of the stores.
 */
export function writeProfileCredential(profileId: string, key: string, value: unknown): void {
	const index = liveCredentialKeys.indexOf(key);
	if (index < 0) return;

	const slot = profileCredentialSlots(profileId)[index];
	if (value === undefined || value === null) {
		credentialStorage.deleteValue(slot);
		return;
	}

	credentialStorage.setValue(slot, value);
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

	const id = allocateProfileId(profiles, makeProfileId);
	const result = upsertProfile(profiles, id, kind, { ...details, label }, now);
	profilesStore.set(result.profiles);
	forgetDroppedProfiles(result.dropped);

	return result.profiles.find((profile) => profile.id === result.id) as Profile;
}

/**
 * Lists the account the device is signed in to, under the id of the profile in
 * use, so the registry row and the credential slot are the same profile. The
 * same account already saved under another id wins that id, and the device
 * follows it: the live credentials are the fresh ones. Guest has no account of
 * its own: signing in from it makes a new profile. An account taking the place
 * of another finds nothing learned about that one.
 */
export function upsertActiveProfile(
	kind: ProfileKind,
	details: Omit<ProfileDetails, 'label'> & { label?: string },
	now = Date.now()
): Profile {
	const profiles = get(profilesStore);
	const active = getActiveProfileId();
	const id = active === GUEST_PROFILE_ID ? allocateProfileId(profiles, makeProfileId) : active;

	const existing = profiles.find((profile) => profile.id === id);
	const label = existing
		? existing.label
		: uniqueProfileLabel(
				profiles,
				details.label?.trim() || details.username?.trim() || defaultProfileLabel
			);

	const result = upsertProfile(profiles, id, kind, { ...details, label }, now);
	profilesStore.set(result.profiles);
	forgetDroppedProfiles(result.dropped);
	// Folded into a profile saved before: nothing stays under the id the sign-in used.
	if (result.id !== id) {
		eraseSavedCredentials(id);
		eraseProfileStorage(id);
	}
	if (result.id !== get(activeProfileIdStore)) setActiveProfile(result.id);

	const account = accountKey(kind, details);
	if (account) {
		// A row of the other kind says nothing about whose the namespace is: builds from before
		// filed a Materialious account as its Invidious link when the server's config came late.
		const listed = profiles.find((profile) => profile.id === result.id);
		const before = listed?.kind === kind ? accountKey(listed.kind, listed) : undefined;
		claimPersonalData(result.id, account, before);
	}

	return result.profiles.find((profile) => profile.id === result.id) as Profile;
}

/**
 * Saves the details of a profile already listed before its account signed in
 * — an "Add account" that was carried out in a reloaded page — keeping its id
 * and the place it already holds in the list.
 */
export function saveProfileDetails(
	profileId: string,
	details: ProfileDetails,
	now = Date.now()
): void {
	const next = refreshProfileById(get(profilesStore), profileId, details, now);
	const kept = new Set(next.map((profile) => profile.id));
	const dropped = get(profilesStore)
		.map((profile) => profile.id)
		.filter((id) => !kept.has(id));
	profilesStore.set(next);
	forgetDroppedProfiles(dropped);
}

/**
 * What a profile folded into another one left on the device: its saved
 * credentials and its copy of the settings. Profile #1's settings are the ones
 * a single-account install has always had, so they are kept.
 */
function forgetDroppedProfiles(ids: readonly string[]): void {
	for (const id of ids) {
		if (id === getActiveProfileId()) continue;
		eraseProfileCredentials(id);
		eraseProfileStorage(id);
	}
}

/**
 * Folds profiles that hold the same account into one, keeping the one in use
 * or the one that can still sign in. Runs when the app loads, which also
 * repairs a list written before sign-in learned to avoid duplicates.
 */
export function mergeSavedDuplicates(): void {
	const merged = mergeDuplicateProfiles(
		get(profilesStore),
		getActiveProfileId(),
		hasSavedCredentials
	);
	if (merged.dropped.length === 0) return;

	profilesStore.set(merged.profiles);
	forgetDroppedProfiles(merged.dropped);
}

/**
 * Drops a saved profile and everything on the device that belongs to it: its
 * saved credentials, its copy of the settings and its local database. The
 * account itself is untouched, and so is any other profile.
 */
export function removeProfile(id: string): void {
	const wasActive = get(activeProfileIdStore) === id;

	profilesStore.set(removeProfileById(get(profilesStore), id));
	eraseProfileCredentials(id);
	eraseProfileStorage(id);
	// #1's settings stay for the device, but what was learned about its owner goes.
	if (id === LEGACY_PROFILE_ID) erasePersonalData(id);

	if (wasActive) {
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
 * The active profile's credentials always live in the live keys
 * (`rawMasterKey`, `materialiousAuthToken`, `authToken`), which is where
 * every install has them and where the credential stores read them. Only the
 * profile that was switched away from has a copy in its own slot, written by
 * `persistActiveCredentials()` and emptied again when it is loaded back.
 */
export function profileCredentialSlots(profileId: string): string[] {
	if (profileId === getActiveProfileId()) return liveCredentialKeys;

	return credentialKeys({ profileId, namespaced: true });
}

/**
 * Saves the active profile's credentials in its own slot, before another takes over.
 * Empty live keys save nothing: they never replace a saved sign-in with none.
 */
export function persistActiveCredentials(): void {
	if (liveCredentialKeys.every((key) => (credentialStorage.getValue(key) ?? null) === null)) return;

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

/**
 * Moves a profile's saved credentials into the live keys, clearing the ones it
 * lacks, and makes it the active profile. Profile #1's slot may be empty (an
 * install that never switched): the live keys are then already its own and are
 * left alone.
 */
export function loadProfileCredentials(profileId: string): void {
	if (profileId === getActiveProfileId()) return;

	if (profileId !== LEGACY_PROFILE_ID || hasSavedCredentials(profileId)) {
		moveSavedCredentials(profileId);
	}

	setActiveProfile(profileId);
}

function moveSavedCredentials(profileId: string): void {
	const source = credentialKeys({ profileId, namespaced: true });
	liveCredentialKeys.forEach((liveKey, index) => {
		const value = credentialStorage.getValue(source[index]);
		if (value === undefined || value === null) {
			credentialStorage.deleteValue(liveKey);
			return;
		}
		credentialStorage.setValue(liveKey, value);
		// One copy only: a later sign-out must not leave one behind to come back.
		credentialStorage.deleteValue(source[index]);
	});
}

/**
 * Takes back the copy the active profile saved for a sign-in that was then
 * abandoned: it returns to the live keys, and none is left in the slot.
 */
export function restoreActiveCredentials(): void {
	const profileId = getActiveProfileId();
	const saved = credentialKeys({ profileId, namespaced: true });
	if (saved.every((key) => (credentialStorage.getValue(key) ?? null) === null)) return;

	moveSavedCredentials(profileId);
}

/** Empties the live keys, once their owner is saved, so another account can sign in to them. */
export function clearLiveCredentials(): void {
	liveCredentialKeys.forEach((key) => credentialStorage.deleteValue(key));
}

export function hasSavedCredentials(profileId: string): boolean {
	const keys = profileCredentialSlots(profileId);
	return liveCredentialKeys.some((_, index) => {
		const value = credentialStorage.getValue(keys[index]);
		return value !== undefined && value !== null;
	});
}

/**
 * Erases the credentials saved for a profile that is being removed. Removing
 * the active profile also signs the device out of it: the live keys are its
 * own, so they go with it.
 */
export function eraseProfileCredentials(profileId: string): void {
	if (profileId === getActiveProfileId()) clearLiveCredentials();
	eraseSavedCredentials(profileId);
}

function eraseSavedCredentials(profileId: string): void {
	for (const key of credentialKeys({ profileId, namespaced: true })) {
		credentialStorage.deleteValue(key);
	}
}

/**
 * Signs the active profile out on this device. Its credentials go, the live keys
 * and its own slot: a copy kept would bring the account back without a password.
 * Profile #1 keeps its row, for the sign-in page to sign back in to. So does a
 * profile when no other has a saved sign-in, and it stays the one in use: the
 * same account then returns to its own settings. Otherwise the row goes, with
 * what the profile kept in storage.
 */
export function signOutActiveProfile(): void {
	const profileId = getActiveProfileId();

	if (profileId === LEGACY_PROFILE_ID) {
		eraseSavedCredentials(profileId);
	} else {
		eraseProfileCredentials(profileId);
		if (profileId !== GUEST_PROFILE_ID) {
			const others = listProfiles().some(
				(profile) => profile.id !== profileId && hasSavedCredentials(profile.id)
			);
			if (!others) return;

			profilesStore.set(removeProfileById(get(profilesStore), profileId));
			eraseProfileStorage(profileId);
		}
	}

	activeProfileIdStore.set(null);
}

/**
 * The saved profile to sign the device in to after `leftId`, preferring the most
 * recently added, or `null` when no other account has a saved sign-in. Asked with
 * the device on guest, so that every profile is read from its own slot.
 */
export function otherSavedProfile(leftId: string): Profile | null {
	const others = listProfiles().filter(
		(profile) => profile.id !== leftId && hasSavedCredentials(profile.id)
	);
	const id = resolveActiveProfileId(others, null);

	return others.find((profile) => profile.id === id) ?? null;
}

/**
 * Lists a profile before its account is signed in, so an "Add account" sign-in
 * that is carried out in a page reloaded onto the reserved id has a row to
 * come back to. It joins the list once and is never left as a second copy.
 */
export function declareProfile(
	kind: ProfileKind,
	details: Omit<ProfileDetails, 'label'> & { label?: string },
	profileId: string,
	now = Date.now()
): Profile {
	const profiles = get(profilesStore);
	const existing = profiles.find((profile) => profile.id === profileId);
	if (existing) return existing;

	const label = uniqueProfileLabel(
		profiles,
		details.label?.trim() || details.username?.trim() || defaultProfileLabel
	);

	const result = upsertProfile(profiles, profileId, kind, { ...details, label }, now);
	profilesStore.set(result.profiles);
	forgetDroppedProfiles(result.dropped);

	return result.profiles.find((profile) => profile.id === result.id) as Profile;
}

/**
 * Drops the reserved profile of an "Add account" sign-in nobody finished,
 * with whatever a half-finished page may have written under its id. The
 * profile that was in use before is not touched: it was never switched away
 * from, so its live credentials are still its own.
 */
export function discardPendingProfile(profileId: string): void {
	eraseProfileCredentials(profileId);
	eraseProfileStorage(profileId);
	profilesStore.set(removeProfileById(get(profilesStore), profileId));
}

mergeSavedDuplicates();
