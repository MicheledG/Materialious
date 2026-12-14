// First-run seed of the recommendation profile from the app's own watch history (no Takeout).
import type { VideoWatchHistory } from '#lib/api/model';
import { emptyProfile, type Profile } from './engine/profile';
import {
	applyHistorySeed,
	seedFromAppHistory,
	shouldSeedFromHistory,
	type HistoryEntry
} from './engine/takeout';

export function toHistoryEntries(history: readonly VideoWatchHistory[]): HistoryEntry[] {
	const out: HistoryEntry[] = [];
	for (const h of history) {
		const at = new Date(h.watched).getTime();
		if (!h.authorId || !h.videoId || !Number.isFinite(at)) continue;
		out.push({
			videoId: h.videoId,
			title: h.title,
			channelId: h.authorId,
			channelName: h.author,
			at
		});
	}
	return out;
}

export interface SeedPorts {
	/** Merges the server copy of the profile into the local one (device may be fresh). */
	sync: () => Promise<void>;
	read: () => Profile;
	update: (change: (p: Profile, now: number) => Profile) => void;
}

/**
 * Seeds once: only when the history is non-empty and the profile, after the server copy has
 * been merged in, has no channels, no reset and no earlier seed. Returns whether it seeded.
 */
export async function seedProfileFromHistory(
	history: readonly VideoWatchHistory[],
	ports: SeedPorts
): Promise<boolean> {
	const entries = toHistoryEntries(history);
	if (entries.length === 0 || !shouldSeedFromHistory(ports.read() ?? emptyProfile())) return false;
	await ports.sync().catch(() => undefined);
	if (!shouldSeedFromHistory(ports.read() ?? emptyProfile())) return false;
	ports.update((p, now) => applyHistorySeed(p, seedFromAppHistory(entries, now), now));
	return true;
}
