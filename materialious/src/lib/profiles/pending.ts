// Adding an account without leaving the one in use.
//
// "Add account" reserves a profile id before anyone has signed in with it:
// the storage namespace points at it — the way a switch does — and the login
// page signs in to it. The registry keeps the id only once the sign-in
// succeeds, so an abandoned sign-in leaves nothing behind in the list.
//
// This module is the pure part of that flow, free of app, browser and
// SvelteKit imports, so it can be unit tested with `node --test`.

import { LEGACY_PROFILE_ID } from './credentialKeys';
import type { Profile } from './registry';

/** What an unfinished "Add account" left on the device. */
export type PendingProfile = {
	/** The id reserved for the account about to sign in. */
	id: string;
	/** The profile that was active when the sign-in started. */
	previousId: string;
	/** Where to return when the sign-in is abandoned, when it is worth returning. */
	returnTo?: string;
};

export type NewProfileId = () => string;

/** A random trailing part, for ids made without `crypto.randomUUID()`. */
function randomSuffix(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}

	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * An id for a profile that is about to be added: a random one, never one the
 * registry already holds and never profile #1's — that id is the key layout a
 * single-account install has always used, so it is only ever reused by an
 * install that has never had a second account.
 */
export function allocateProfileId(existing: readonly Profile[], random: NewProfileId): string {
	const taken = new Set(existing.map((profile) => profile.id));
	taken.add(LEGACY_PROFILE_ID);

	// Bounded, so a generator that keeps colliding cannot hang the caller.
	for (let attempt = 0; attempt < 16; attempt++) {
		const id = random();
		if (id && !taken.has(id)) return id;
	}

	let id: string;
	do {
		id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
	} while (taken.has(id));

	return id;
}

export function makeProfileId(): string {
	return randomSuffix();
}
