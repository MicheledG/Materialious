// The recommendation profile of the signed-in account on this device: kept locally per account, and
// synced as encrypted keyValue rows when the account lives on a Materialious backend.
import { get, writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage, onPersonalDataErased } from '#lib/stores/storage';
import { isMaterialiousAccountActive } from '#lib/backend';
import { getKeyValuesStrict, replaceKeyValues } from '#lib/api/backend/keyvalue';
import { syncWithGuard } from './syncGuard';
import { feedProfileKeys } from './profileKeys';
import type { Seen } from './seen';
import { emptyProfile, resetLearning, type Profile } from './engine/profile';

export const feedProfileStore: Writable<Profile> = persist(
	writable<Profile>(emptyProfile()),
	createStorage(),
	'feedProfile'
);

/** How often each card was shown on this device: see `seen.ts`. */
export const feedSeenStore: Writable<Seen> = persist(
	writable<Seen>({}),
	createStorage(),
	'feedSeen'
);

export const feedDeviceStore: Writable<string> = persist(
	writable<string>(''),
	createStorage(),
	'feedDevice'
);

export function deviceId(): string {
	let id = get(feedDeviceStore);
	if (!id) {
		id = Math.random().toString(36).slice(2, 8);
		feedDeviceStore.set(id);
	}
	return id;
}

/** Applies a change to the profile and schedules the sync. */
export function updateProfile(
	change: (profile: Profile, now: number, device: string) => Profile
): void {
	const now = Date.now();
	feedProfileStore.update((profile) => change(profile ?? emptyProfile(), now, deviceId()));
	scheduleSync();
}

let timer: ReturnType<typeof setTimeout> | undefined;
let syncing: Promise<void> | undefined;

onPersonalDataErased(() => {
	clearTimeout(timer);
	feedProfileStore.set(emptyProfile());
	feedSeenStore.set({});
});

export function scheduleSync(delay = 5000): void {
	if (!isMaterialiousAccountActive()) return;
	clearTimeout(timer);
	timer = setTimeout(() => void syncProfile(), delay);
}

/** Reads the stored profile, merges it into the local one, and writes the result back. */
export function syncProfile(): Promise<void> {
	if (!isMaterialiousAccountActive()) return Promise.resolve();
	syncing ??= (async () => {
		try {
			const outcome = await syncWithGuard({
				read: async () => {
					const rows = await getKeyValuesStrict(feedProfileKeys);
					return rows as Map<string, unknown>;
				},
				write: (rows, remove) => replaceKeyValues(rows, remove),
				wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
				local: () => get(feedProfileStore) ?? emptyProfile(),
				setLocal: (profile) => feedProfileStore.set(profile),
				now: Date.now
			});
			void outcome;
		} catch {
			// Offline or older backend: the next change tries again.
		} finally {
			syncing = undefined;
		}
	})();
	return syncing;
}

/**
 * Forgets what was learned and starts a new epoch; every device that syncs adopts the epoch and drops
 * its older counters and topics. Explicit prefs (priorities, groups, hidden) stay.
 */
export async function resetProfile(): Promise<void> {
	feedProfileStore.update((profile) => resetLearning(profile ?? emptyProfile(), Date.now()));
	await syncProfile();
}
