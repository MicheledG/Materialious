// The recommendation profile of the signed-in account on this device: kept locally per account, and
// synced as encrypted keyValue rows when the account lives on a Materialious backend.
import { get, writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from '#lib/stores/storage';
import { isMaterialiousAccountActive } from '#lib/backend';
import { addOrUpdateKeyValue, deleteKeyValue, getKeyValues } from '#lib/api/backend/keyvalue';
import { feedProfileKeys } from './profileKeys';
import {
	emptyProfile,
	joinChunks,
	mergeProfiles,
	parseProfile,
	resetLearning,
	serializeProfile,
	type Profile
} from './engine/profile';
import { planWrites, readChunks } from './homeModel';

export const feedProfileStore: Writable<Profile> = persist(
	writable<Profile>(emptyProfile()),
	createStorage(),
	'feedProfile'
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
let chunksOnServer = 0;
let syncing: Promise<void> | undefined;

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
			const read = new Map<string, string>();
			const stored = await getKeyValues(feedProfileKeys);
			const n = stored.get('feedProfile.n');
			if (n !== null && n !== undefined) read.set('feedProfile.n', String(n));
			const count = Number(n);
			for (let i = 0; Number.isInteger(count) && i < count; i++) {
				const chunk = stored.get(`feedProfile.${i}`);
				if (typeof chunk === 'string') read.set(`feedProfile.${i}`, chunk);
			}
			chunksOnServer = Number.isInteger(count) ? count : 0;
			const chunks = readChunks((key) => read.get(key));
			let merged = get(feedProfileStore) ?? emptyProfile();
			if (chunks) {
				try {
					merged = mergeProfiles(merged, parseProfile(joinChunks(chunks)));
				} catch {
					// A damaged remote copy is replaced by the local one.
				}
			}
			const text = serializeProfile(merged, Date.now());
			feedProfileStore.set(parseProfile(text));
			const plan = planWrites(text, chunksOnServer, (key) => read.get(key));
			for (const [key, value] of plan.rows) await addOrUpdateKeyValue(key, value);
			for (const key of plan.remove) await deleteKeyValue(key);
			chunksOnServer = plan.count;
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
