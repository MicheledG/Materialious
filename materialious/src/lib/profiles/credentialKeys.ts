// Where each profile's credentials live in storage.
//
// Profile #1 keeps reading and writing the keys a single-account install has
// always used, so upgrading changes nothing on disk. Further profiles write
// the same keys under `<id>:`. A profile's credentials are sealed like the
// rest of Materialious's per-account data: whoever can read the storage can
// read the account.

export const LEGACY_PROFILE_ID = '1';

export const tokenKey = 'materialiousAuthToken';
export const masterKeyKey = 'rawMasterKey';
export const invidiousKey = 'authToken';

/** The order of `liveCredentialKeys` and `credentialKeys`: master key, token, Invidious link. */
export const liveCredentialKeys = [masterKeyKey, tokenKey, invidiousKey];

/** The profile a storage key belongs to. */
export interface CredentialKey {
	profileId: string;
	/** False for the live keys, true to address a profile's own slot. */
	namespaced: boolean;
}

/**
 * The prefix a profile's storage keys carry: `''` for profile #1 — the key
 * layout every single-account install has — and `<id>:` for the others.
 */
export function profileStoragePrefix(profileId: string): string {
	return profileId === LEGACY_PROFILE_ID ? '' : `${profileId}:`;
}

/** The namespaced prefix for a profile: `''` for the live keys. */
export function namespacePrefix(keying: CredentialKey): string {
	return keying.namespaced ? profileStoragePrefix(keying.profileId) : '';
}

/** The storage keys holding a profile's credentials, in `liveCredentialKeys` order. */
export function credentialKeys(keying: CredentialKey): string[] {
	const prefix = namespacePrefix(keying);
	return liveCredentialKeys.map((key) => `${prefix}${key}`);
}
