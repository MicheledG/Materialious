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
	/** False while profiles share the live keys (see `namespacingEnabled`). */
	namespaced: boolean;
}

/** The namespaced prefix for a profile: `''` for the live keys. */
export function namespacePrefix(keying: CredentialKey): string {
	return keying.namespaced && keying.profileId !== LEGACY_PROFILE_ID ? `${keying.profileId}:` : '';
}

/** The storage keys holding a profile's credentials, in `liveCredentialKeys` order. */
export function credentialKeys(keying: CredentialKey): string[] {
	const prefix = namespacePrefix(keying);
	return liveCredentialKeys.map((key) => `${prefix}${key}`);
}
