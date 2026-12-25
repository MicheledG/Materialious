// Which storage keys belong to the profile in use, and the one-time move of the installs
// made before profiles had keys of their own. Pure, so it can be tested with `node --test`.
import { deserialize, serialize } from '@macfja/serializer';
import {
	GUEST_PROFILE_ID,
	LEGACY_PROFILE_ID,
	liveCredentialKeys,
	profileStoragePrefix
} from './credentialKeys';
import { mergeDuplicateProfiles, parseProfiles } from './registry';

/**
 * What every profile shares: the live credentials, which are whoever's is active (see
 * `profiles/store.ts`), which server the device talks to, and the device's own capabilities.
 */
export const deviceStorageKeys: ReadonlySet<string> = new Set([
	...liveCredentialKeys,
	'materialiousBackendUrl',
	'invidiousInstance',
	'backendInUse',
	'disableSettingsSync',
	'allowInsecureRequests',
	'customTitleBar',
	'androidUseNativeShare',
	'disableUpdateChecks'
]);

/** What was learned about one person: never handed to another. */
export const personalStorageKeys: readonly string[] = [
	'feedProfile',
	'feedSeen',
	'uploadsSeen',
	'channelLatest',
	'searchHistory'
];

/** Set once the move below has run on this device. */
export const MIGRATION_KEY = 'profileNamespaces';

type KeyStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function read(storage: KeyStorage, key: string): unknown {
	const raw = storage.getItem(key);
	return raw === null ? null : deserialize(raw);
}

/** The profile a page loading now belongs to: #1 until another was chosen. */
export function readActiveProfileId(storage: KeyStorage): string {
	const id = read(storage, 'activeProfile');
	return typeof id === 'string' && id ? id : LEGACY_PROFILE_ID;
}

/**
 * Until now every profile read and wrote the unprefixed keys. With one saved profile they are
 * its own, and go under its prefix when it is not #1. With several they hold a mix: the active
 * profile keeps the settings, and nobody gets what was learned.
 *
 * Runs before any store reads. Interrupted, it runs again to the same result: the marker is
 * written last, and a key already removed is never copied over the copy made of it.
 */
export function migrateProfileStorage(storage: KeyStorage, keys: readonly string[]): void {
	if (storage.getItem(MIGRATION_KEY) !== null) return;

	const active = readActiveProfileId(storage);
	const saved = mergeDuplicateProfiles(
		parseProfiles(read(storage, 'profiles')),
		active
	).profiles.map((profile) => profile.id);
	const several = saved.length > 1;
	const owner = several ? active : saved[0];
	const moved = !!owner && owner !== LEGACY_PROFILE_ID && owner !== GUEST_PROFILE_ID;

	if (moved) {
		for (const key of keys) {
			if (deviceStorageKeys.has(key) || (several && personalStorageKeys.includes(key))) continue;
			const value = storage.getItem(key);
			if (value !== null) storage.setItem(`${profileStoragePrefix(owner)}${key}`, value);
		}
	}

	if (several) {
		for (const id of new Set([LEGACY_PROFILE_ID, GUEST_PROFILE_ID, ...saved])) {
			for (const key of personalStorageKeys) {
				storage.removeItem(`${profileStoragePrefix(id)}${key}`);
			}
		}
	} else if (moved && active === owner) {
		// Copied above. Left behind, a later sign-in as #1 would read them.
		for (const key of personalStorageKeys) storage.removeItem(key);
	}

	storage.setItem(MIGRATION_KEY, serialize(true));
}
