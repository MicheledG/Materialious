// Saved profiles: what an account looks like on this device.
//
// A profile is purely a client-side bundle: its credentials live in storage
// (see `credentials.ts`), never on the server. This module is the pure part of
// that bundle, free of app, browser and SvelteKit imports, so it can be unit
// tested with `node --test`.

export type ProfileKind = 'materialious' | 'invidious';

export type Profile = {
	id: string;
	label: string;
	kind: ProfileKind;
	/** Materialious accounts only. */
	username?: string;
	/** Materialious accounts only: the server this account lives on. */
	backendUrl?: string;
	/** Invidious accounts only. */
	instance?: string;
	addedAt: number;
};

export const defaultProfileLabel = 'Profile';

/** The registry as persisted: an array, or nothing at all. */
export function parseProfiles(raw: unknown): Profile[] {
	let value = raw;

	// Configured entry points may hand over the serialized form.
	if (typeof value === 'string') {
		try {
			value = JSON.parse(value);
		} catch {
			return [];
		}
	}

	if (!Array.isArray(value)) return [];

	const seen = new Set<string>();
	const profiles: Profile[] = [];

	for (const candidate of value) {
		if (!candidate || typeof candidate !== 'object') continue;

		const { id, kind } = candidate as Record<string, unknown>;
		if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue;
		if (kind !== 'materialious' && kind !== 'invidious') continue;

		seen.add(id);
		profiles.push(sanitizeProfile(candidate as Profile));
	}

	return profiles;
}

function sanitizeOptionalString(value: unknown): string | undefined {
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function sanitizeProfile(profile: Profile): Profile {
	const sanitized: Profile = {
		id: profile.id,
		label:
			typeof profile.label === 'string' && profile.label.trim()
				? profile.label
				: defaultProfileLabel,
		kind: profile.kind,
		addedAt:
			typeof profile.addedAt === 'number' && Number.isFinite(profile.addedAt) ? profile.addedAt : 0
	};

	const username = sanitizeOptionalString(profile.username);
	const backendUrl = sanitizeOptionalString(profile.backendUrl);
	const instance = sanitizeOptionalString(profile.instance);
	if (username) sanitized.username = username;
	if (backendUrl) sanitized.backendUrl = backendUrl;
	if (instance) sanitized.instance = instance;

	return sanitized;
}

export type ProfileDetails = {
	label: string;
	username?: string;
	backendUrl?: string;
	instance?: string;
};

export type UpsertResult = {
	profiles: Profile[];
	/** The profile that now holds the account: `id`, or the matched one's. */
	id: string;
	/** True when an existing profile already held the account. */
	replaced: boolean;
	/**
	 * Profiles removed because they held the same account as `id`. The caller
	 * owns what they left on the device (credentials, settings, database).
	 */
	dropped: string[];
};

/**
 * Adds a profile, or replaces the existing one when the same account is
 * already saved, so the list never holds two unusable duplicates.
 *
 * Two Materialious accounts are the same account when they share the server
 * and the username (case-insensitively); two Invidious accounts when they
 * share the instance and the username. A profile without a username cannot be
 * compared, so it never matches an existing one.
 */
export function upsertProfile(
	profiles: readonly Profile[],
	id: string,
	kind: ProfileKind,
	details: ProfileDetails,
	now: number
): UpsertResult {
	const label = details.label.trim() || defaultProfileLabel;

	const next: Profile = {
		id,
		label,
		kind,
		addedAt: now
	};
	if (kind === 'materialious') {
		next.username = sanitizeOptionalString(details.username);
		next.backendUrl = sanitizeOptionalString(details.backendUrl);
	} else {
		next.username = sanitizeOptionalString(details.username);
		next.instance = sanitizeOptionalString(details.instance);
	}

	const existing = profiles.find((profile) => profile.id === id);
	if (existing) {
		// A sign-in that finishes under a reserved id can be an account saved
		// under another one: the id in use stays, the older copy goes.
		const copies = profiles.filter((profile) => sameAccount(profile, next));
		if (copies.length === 0) {
			return {
				profiles: profiles.map((profile) => (profile.id === id ? next : profile)),
				id,
				replaced: false,
				dropped: []
			};
		}

		const merged = mergedProfile({ ...next, addedAt: existing.addedAt }, copies);
		return {
			profiles: profiles
				.filter((profile) => !copies.includes(profile))
				.map((profile) => (profile.id === id ? merged : profile)),
			id,
			replaced: true,
			dropped: copies.map((copy) => copy.id)
		};
	}

	const duplicate = profiles.find((profile) => sameAccount(profile, next));
	if (duplicate) {
		// Keep the saved id (credentials and per-profile data are keyed on it)
		// and the original addedAt, which orders the list.
		const replacement: Profile = {
			...next,
			id: duplicate.id,
			addedAt: duplicate.addedAt,
			label: duplicate.label
		};
		return {
			profiles: profiles.map((profile) => (profile.id === duplicate.id ? replacement : profile)),
			id: duplicate.id,
			replaced: true,
			dropped: []
		};
	}

	return { profiles: [...profiles, next], id, replaced: false, dropped: [] };
}

/** The profile that stays when `copies` are folded into it: oldest position, plain label. */
function mergedProfile(kept: Profile, copies: readonly Profile[]): Profile {
	const addedAt = Math.min(kept.addedAt, ...copies.map((copy) => copy.addedAt));
	const suffixed = /^(.*) \(\d+\)$/.exec(kept.label);
	const base = suffixed?.[1];
	const label =
		base && (base === (kept.username ?? '') || copies.some((copy) => copy.label === base))
			? base
			: kept.label;

	return { ...kept, addedAt, label };
}

/**
 * Folds saved profiles that hold the same account into one. The survivor is
 * the one in use, else the one `hasCredentials` says can still sign in, else
 * the most recently added; the others are returned as `dropped`.
 */
export function mergeDuplicateProfiles(
	profiles: readonly Profile[],
	activeId: string | null | undefined,
	hasCredentials: (id: string) => boolean = () => false
): { profiles: Profile[]; dropped: string[] } {
	const rank = (profile: Profile) =>
		(profile.id === activeId ? 4 : 0) + (hasCredentials(profile.id) ? 2 : 0);

	const dropped = new Set<string>();
	const survivors = new Map<string, Profile>();

	for (const profile of profiles) {
		if (dropped.has(profile.id)) continue;

		const copies = profiles.filter(
			(other) => other !== profile && !dropped.has(other.id) && sameAccount(profile, other)
		);
		if (copies.length === 0) continue;

		const group = [profile, ...copies];
		let best = group[0];
		for (const candidate of group) {
			const better =
				rank(candidate) > rank(best) ||
				(rank(candidate) === rank(best) && candidate.addedAt > best.addedAt);
			if (better) best = candidate;
		}

		const others = group.filter((member) => member !== best);
		for (const other of others) dropped.add(other.id);
		survivors.set(best.id, mergedProfile(best, others));
	}

	if (dropped.size === 0) return { profiles: [...profiles], dropped: [] };

	return {
		profiles: profiles
			.filter((profile) => !dropped.has(profile.id))
			.map((profile) => survivors.get(profile.id) ?? profile),
		dropped: [...dropped]
	};
}

/** Names an account wherever it is saved; `undefined` when the details cannot tell. */
export function accountKey(
	kind: ProfileKind,
	{ username, backendUrl, instance }: Omit<ProfileDetails, 'label'>
): string | undefined {
	const origin = normalizeOrigin(kind === 'materialious' ? backendUrl : instance);
	return username && origin ? `${kind}|${origin}|${username.toLowerCase()}` : undefined;
}

export function sameAccount(a: Profile, b: Profile): boolean {
	if (a.id === b.id) return false;
	if (a.kind !== b.kind) return false;
	if (!a.username || !b.username) return false;

	const usernameMatches = a.username.toLowerCase() === b.username.toLowerCase();
	const origin = normalizeOrigin(a.kind === 'materialious' ? a.backendUrl : a.instance);
	const otherOrigin = normalizeOrigin(b.kind === 'materialious' ? b.backendUrl : b.instance);

	return usernameMatches && !!origin && !!otherOrigin && origin === otherOrigin;
}

/** A server address compared without case or trailing slashes. */
function normalizeOrigin(url: string | undefined): string {
	return (url ?? '').trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * Saves a fresh sign-in to a profile already declared through `declareProfile`:
 * same id, because its credentials and namespaced settings are keyed on it,
 * but the facts the server has just given (the username, the account's origin).
 */
export function refreshProfileById(
	profiles: readonly Profile[],
	id: string,
	details: ProfileDetails,
	now: number
): Profile[] {
	const existing = profiles.find((profile) => profile.id === id);
	if (!existing) return [...profiles];

	return upsertProfile(profiles, id, existing.kind, details, now).profiles;
}

export function removeProfileById(profiles: readonly Profile[], id: string): Profile[] {
	return profiles.filter((profile) => profile.id !== id);
}

export function renameProfileById(
	profiles: readonly Profile[],
	id: string,
	label: string
): Profile[] {
	const trimmed = label.trim();
	if (!trimmed) return [...profiles];

	return profiles.map((profile) => (profile.id === id ? { ...profile, label: trimmed } : profile));
}

/**
 * The profile to make active: the requested one when it is still saved,
 * otherwise the most recently added, so deleting the active profile moves to
 * another one instead of leaving none.
 */
export function resolveActiveProfileId(
	profiles: readonly Profile[],
	requestedId: string | null | undefined
): string | null {
	if (requestedId && profiles.some((profile) => profile.id === requestedId)) {
		return requestedId;
	}

	let best: Profile | undefined;
	for (const profile of profiles) {
		if (!best || profile.addedAt >= best.addedAt) best = profile;
	}

	return best?.id ?? null;
}

/** A label no other profile already shows. */
export function uniqueProfileLabel(profiles: readonly Profile[], base: string): string {
	const taken = new Set(profiles.map((profile) => profile.label));
	if (!taken.has(base)) return base;

	for (let suffix = 2; ; suffix++) {
		const candidate = `${base} (${suffix})`;
		if (!taken.has(candidate)) return candidate;
	}
}
