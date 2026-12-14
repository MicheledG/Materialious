// The profile sync with the clobber guard the native app has: a copy on the server that cannot be
// read is never written over, a first sync only uploads what it has merged with the download, and a
// write that would leave fewer channels than the server holds is refused unless a newer reset won.
// Pure: every effect is a port, unit tested with a fake store (test/feed-sync-guard.test.ts).
import {
	emptyProfile,
	joinChunks,
	mergeProfiles,
	parseProfile,
	serializeProfile,
	type Profile
} from './engine/profile';
import { planWrites, readChunks } from './homeModel';

export type SyncOutcome =
	| { status: 'written'; rows: number }
	| { status: 'unchanged' }
	| { status: 'read-failed' }
	| { status: 'unreadable-remote' }
	| { status: 'fewer-channels' };

export interface SyncPorts {
	/** Every feedProfile row the server holds, decrypted; throws when it cannot say. */
	read: () => Promise<Map<string, string | unknown>>;
	write: (key: string, value: string) => Promise<void>;
	remove: (key: string) => Promise<void>;
	local: () => Profile;
	setLocal: (profile: Profile) => void;
	now: () => number;
	/** The text that would be stored; a test swaps it for one that loses channels. */
	serialize?: (profile: Profile, now: number) => string;
}

const channelCount = (p: Profile) => Object.keys(p.channels).length;

export async function syncWithGuard(ports: SyncPorts): Promise<SyncOutcome> {
	let stored: Map<string, unknown>;
	try {
		stored = await ports.read();
	} catch {
		// Offline, refused or undecryptable rows: nothing was downloaded, so nothing is uploaded.
		return { status: 'read-failed' };
	}
	const read = new Map<string, string>();
	for (const [key, value] of stored) if (typeof value === 'string') read.set(key, value);

	const n = stored.get('feedProfile.n');
	const hasRemote = n !== undefined && n !== null;
	let remote: Profile | undefined;
	if (hasRemote) {
		const chunks = readChunks((key) => read.get(key));
		if (!chunks) return { status: 'unreadable-remote' };
		try {
			remote = parseProfile(joinChunks(chunks));
		} catch {
			return { status: 'unreadable-remote' };
		}
	} else if (stored.has('feedProfile.0')) {
		// Chunks without their count: a copy that is not whole.
		return { status: 'unreadable-remote' };
	}

	const merged = mergeProfiles(ports.local() ?? emptyProfile(), remote ?? emptyProfile());
	const text = (ports.serialize ?? serializeProfile)(merged, ports.now());
	const next = parseProfile(text);
	ports.setLocal(next);

	if (
		remote &&
		channelCount(next) < channelCount(remote) &&
		(next.epoch ?? 0) <= (remote.epoch ?? 0)
	) {
		return { status: 'fewer-channels' };
	}

	const serverChunks = Number.isInteger(Number(n)) ? Number(n) : 0;
	const plan = planWrites(text, serverChunks, (key) => read.get(key));
	for (const [key, value] of plan.rows) await ports.write(key, value);
	for (const key of plan.remove) await ports.remove(key);
	return plan.rows.length || plan.remove.length
		? { status: 'written', rows: plan.rows.length }
		: { status: 'unchanged' };
}
