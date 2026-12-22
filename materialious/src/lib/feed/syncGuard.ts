// The profile sync with the clobber guard the native app has: when the server cannot be read nothing is
// written, a first sync only uploads what it has merged with the download, and a write that would lose
// many of the server's channels is refused unless a newer reset won. A copy that arrives whole but is
// damaged (two devices wrote their rows at once) is replaced by this device's own.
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
	/** Stores and deletes rows as one step: a reader sees all of it or none. */
	write: (rows: [string, string][], remove: string[]) => Promise<void>;
	/** Waits before a damaged copy is read again. */
	wait: (ms: number) => Promise<void>;
	local: () => Profile;
	setLocal: (profile: Profile) => void;
	now: () => number;
	/** The text that would be stored; a test swaps it for one that loses channels. */
	serialize?: (profile: Profile, now: number) => string;
}

const channelCount = (p: Profile) => Object.keys(p.channels).length;

/** A device that writes row by row takes about a second; a copy still damaged after this will stay so. */
export const DAMAGED_WAIT_MS = 5000;
/** The size budget may trim a tenth of the channels at a time; a bigger loss is a bug, and is not uploaded. */
const MIN_KEPT = 0.8;

type Remote =
	| { kind: 'absent'; chunks: number; rows: Map<string, string> }
	| { kind: 'found'; profile: Profile; chunks: number; rows: Map<string, string> }
	| { kind: 'damaged'; chunks: number; rows: Map<string, string> };

/** The server's copy. Throws when it cannot be read, or a row does not decrypt. */
async function readRemote(ports: SyncPorts): Promise<Remote> {
	const rows = new Map<string, string>();
	for (const [key, value] of await ports.read())
		if (value !== null && value !== undefined) rows.set(key, String(value));
	const stored = [...rows.keys()].filter((key) => /^feedProfile\.\d+$/.test(key));
	const chunks = stored.reduce((most, key) => Math.max(most, Number(key.slice(12)) + 1), 0);
	if (rows.size === 0) return { kind: 'absent', chunks, rows };
	const text = readChunks((key) => rows.get(key));
	if (text) {
		try {
			JSON.parse(joinChunks(text));
			return { kind: 'found', profile: parseProfile(joinChunks(text)), chunks, rows };
		} catch {
			// Chunks of two different writes.
		}
	}
	return { kind: 'damaged', chunks, rows };
}

const sameRows = (a: Map<string, string>, b: Map<string, string>) =>
	a.size === b.size && [...a].every(([key, value]) => b.get(key) === value);

export async function syncWithGuard(ports: SyncPorts): Promise<SyncOutcome> {
	let remote: Remote;
	try {
		remote = await readRemote(ports);
		if (remote.kind === 'damaged') {
			// Perhaps another device is in the middle of a write: look again. A copy that stays damaged holds
			// nothing to lose, and refusing to replace it would stop every device's sync for good.
			await ports.wait(DAMAGED_WAIT_MS);
			const again = await readRemote(ports);
			if (again.kind === 'damaged' && !sameRows(again.rows, remote.rows))
				return { status: 'unreadable-remote' };
			remote = again;
		}
	} catch {
		// Offline, refused or undecryptable rows: nothing was downloaded, so nothing is uploaded.
		return { status: 'read-failed' };
	}

	const local = ports.local() ?? emptyProfile();
	const theirs = remote.kind === 'found' ? remote.profile : undefined;
	// A device that has learned nothing leaves the repair to one that has.
	if (remote.kind === 'damaged' && channelCount(local) === 0)
		return { status: 'unreadable-remote' };

	const merged = mergeProfiles(local, theirs ?? emptyProfile());
	const text = (ports.serialize ?? serializeProfile)(merged, ports.now());
	const next = parseProfile(text);
	ports.setLocal(next);

	if (
		theirs &&
		channelCount(next) < channelCount(theirs) * MIN_KEPT &&
		(next.epoch ?? 0) <= (theirs.epoch ?? 0)
	) {
		return { status: 'fewer-channels' };
	}

	const { rows } = remote;
	const plan = planWrites(text, remote.chunks, (key) => rows.get(key));
	if (!plan.rows.length && !plan.remove.length) return { status: 'unchanged' };
	// Every row, not only the changed ones: another device may have written since the read, and its rows
	// must not end up beside ours.
	const whole = planWrites(text, remote.chunks);
	await ports.write(whole.rows, whole.remove);
	return { status: 'written', rows: whole.rows.length };
}
