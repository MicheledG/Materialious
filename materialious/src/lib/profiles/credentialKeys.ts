// Where each profile's credentials live in storage.
//
// The active profile reads and writes the keys a single-account install has
// always used (the live keys), so upgrading changes nothing on disk. Every
// profile, #1 included, keeps its saved copy under `<id>:` while another is
// active. A profile's credentials are sealed like the rest of Materialious's per-account data: whoever can read the storage can
// read the account.

export const LEGACY_PROFILE_ID = '1';

/** The pseudo profile with no account. Never listed in the registry. */
export const GUEST_PROFILE_ID = 'guest';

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

/**
 * The prefix of a profile's own credential slot: `''` for the live keys. Unlike
 * the settings prefix, profile #1 has a slot of its own, `1:`: its live keys
 * are the ones another profile loads over, so its saved copy cannot sit there.
 */
export function namespacePrefix(keying: CredentialKey): string {
	return keying.namespaced ? `${keying.profileId}:` : '';
}

/** The storage keys holding a profile's credentials, in `liveCredentialKeys` order. */
export function credentialKeys(keying: CredentialKey): string[] {
	const prefix = namespacePrefix(keying);
	return liveCredentialKeys.map((key) => `${prefix}${key}`);
}
