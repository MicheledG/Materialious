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

/** Which account the personal keys of a namespace are about. */
export const OWNER_KEY = 'personalOwner';

/**
 * Where a profile's personal keys are: `<id>:`, profile #1 included. A tab still running a build
 * from before keeps writing whoever is active to the unprefixed names, so those are never read.
 */
export function personalPrefix(profileId: string): string {
	return `${profileId}:`;
}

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

function isStorageFull(error: unknown): boolean {
	const name = (error as Error | undefined)?.name;
	return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/** False when there is no room for it. */
function write(storage: KeyStorage, key: string, value: string): boolean {
	try {
		storage.setItem(key, value);
		return true;
	} catch (error) {
		if (isStorageFull(error)) return false;
		throw error;
	}
}

/**
 * Copies before removing. With no room for two, the original goes first, and a copy that still
 * does not fit is lost: what was learned is worth less than an app that starts.
 */
function moveValue(storage: KeyStorage, from: string, to: readonly string[]): void {
	const value = storage.getItem(from);
	if (value === null) return;

	for (const name of to) {
		if (write(storage, name, value)) continue;
		storage.removeItem(from);
		write(storage, name, value);
	}
	storage.removeItem(from);
}

/**
 * Until now every profile read and wrote the unprefixed keys. With one saved profile they are
 * its own: the settings go under its prefix when it is not #1, what was learned under its id.
 * With several they hold a mix: the active profile keeps the settings, and nobody gets what was
 * learned.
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
			if (deviceStorageKeys.has(key) || personalStorageKeys.includes(key)) continue;
			const value = storage.getItem(key);
			if (value !== null) storage.setItem(`${profileStoragePrefix(owner)}${key}`, value);
		}
	}

	if (several) {
		for (const id of new Set([LEGACY_PROFILE_ID, GUEST_PROFILE_ID, ...saved])) {
			for (const key of personalStorageKeys) storage.removeItem(`${personalPrefix(id)}${key}`);
		}
		for (const key of personalStorageKeys) storage.removeItem(key);
	} else {
		// The only profile, and #1 too when the device was on it rather than on that one.
		const heirs = moved ? [owner] : [];
		if (!moved || active !== owner) heirs.push(LEGACY_PROFILE_ID);
		// Smallest first: with no room left, the least is lost to make room for the rest.
		const size = (key: string) => storage.getItem(key)?.length ?? 0;
		for (const key of [...personalStorageKeys].sort((a, b) => size(a) - size(b))) {
			const names = heirs.map((id) => `${personalPrefix(id)}${key}`);
			moveValue(storage, key, names);
		}
	}

	storage.setItem(MIGRATION_KEY, serialize(true));
}
