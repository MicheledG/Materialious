import { parseProfile, serializeProfile } from './engine/profile';
import { applyTakeoutSeed, type TakeoutSeed } from './engine/takeout';
import { scheduleSync, updateProfile } from './profileStore';
import { forgetSources } from './homeData';
import { seedFromFiles } from './takeoutFiles';

export interface ImportSummary {
	videos: number;
	channels: number;
	subscriptions: number;
	liked: number;
	searches: number;
}

/** Parses the picked files off the main thread when a worker is available. */
export function readTakeout(files: File[]): Promise<TakeoutSeed> {
	const now = Date.now();
	if (typeof Worker === 'undefined') return seedFromFiles(files, now);
	return new Promise((resolve, reject) => {
		const worker = new Worker(new URL('./takeout.worker.ts', import.meta.url), { type: 'module' });
		worker.onmessage = (event: MessageEvent<{ seed?: TakeoutSeed; error?: string }>) => {
			worker.terminate();
			if (event.data.seed) resolve(event.data.seed);
			else reject(new Error(event.data.error ?? 'Import failed'));
		};
		worker.onerror = (event) => {
			worker.terminate();
			reject(new Error(event.message));
		};
		worker.postMessage({ files, now });
	});
}

export function summarize(seed: TakeoutSeed): ImportSummary {
	return {
		videos: seed.stats.historyEntries,
		channels: seed.stats.channels,
		subscriptions: seed.stats.subscriptions,
		liked: seed.stats.liked,
		searches: seed.stats.searches
	};
}

/** Adds the seed to the profile (a second import replaces the first) and syncs it. */
export function applySeed(seed: TakeoutSeed): void {
	// A Takeout holds thousands of channels and topics; keep what the profile can hold before it is stored.
	updateProfile((p, now) => parseProfile(serializeProfile(applyTakeoutSeed(p, seed), now)));
	forgetSources();
	scheduleSync(500);
}
