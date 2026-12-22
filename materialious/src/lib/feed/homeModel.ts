// What Home does with the engine, without stores or the network, so it runs under `node --test`.
import { isShortItem } from '../filtering/shorts.js';
import { splitChunks } from './engine/profile.js';
import {
	HOME_HEAD as ENGINE_HOME_HEAD,
	layoutHome,
	toCandidate as engineCandidate,
	type Block as EngineBlock,
	type HomeItem
} from './engine/home.js';
import type { Candidate, Source } from './engine/rank.js';
import type { Section } from './engine/shelves.js';

/** A video of the subscription feed or a related / trending / popular list as an engine candidate. */
export function toCandidate(
	item: HomeItem & { liveVideo?: boolean; premiereTimestamp?: number },
	source: Source,
	seedVideoId?: string
): Candidate | undefined {
	const feedItem = source === 'subscription' || source === 'takeoutChannel';
	return engineCandidate(
		feedItem ? { ...item, short: isShortItem(item) } : item,
		source,
		seedVideoId
	);
}

/** The blocks of a vertical Home without a Shorts shelf (the web's new UI draws its own). */
export type Block = Exclude<EngineBlock, { kind: 'shorts' }>;

/** Items of For you shown before the first shelf. */
export const HOME_HEAD = ENGINE_HOME_HEAD;

export function layoutSections(sections: readonly Section[], head = HOME_HEAD): Block[] {
	return layoutHome(sections, { head }) as Block[];
}

/** Translation key and parameters for a reason code. */
export function reasonText(reason: string): {
	key: string;
	param?: 'topic' | 'video';
	value?: string;
} {
	const colon = reason.indexOf(':');
	const code = colon < 0 ? reason : reason.slice(0, colon);
	const value = colon < 0 ? undefined : reason.slice(colon + 1);
	switch (code) {
		case 'subscribed':
		case 'takeoutChannel':
		case 'trending':
		case 'explore':
		case 'continue':
			return { key: `newUi.why.${code}` };
		case 'topic':
		case 'followTopic':
			return { key: `newUi.why.${code}`, param: 'topic', value };
		case 'because':
			return { key: 'newUi.why.because', param: 'video', value };
		default:
			return { key: 'newUi.why.explore' };
	}
}

/** The rows to write for a profile, and the stale chunk rows to delete when it shrank. */
export function planWrites(
	serialized: string,
	previousChunks: number,
	onServer: (key: string) => string | undefined = () => undefined
): { rows: [string, string][]; remove: string[]; count: number } {
	const chunks = splitChunks(serialized);
	const all: [string, string][] = chunks.map((chunk, i) => [`feedProfile.${i}`, chunk]);
	all.push(['feedProfile.n', String(chunks.length)]);
	// A row the server already holds as it is would only be written back unchanged.
	const rows = all.filter(([key, value]) => onServer(key) !== value);
	const remove: string[] = [];
	for (let i = chunks.length; i < previousChunks; i++) remove.push(`feedProfile.${i}`);
	return { rows, remove, count: chunks.length };
}

/** Merges any number of blocks of a keyValue read into one profile text, or null if incomplete. */
export function readChunks(get: (key: string) => string | undefined): string[] | null {
	const n = Number(get('feedProfile.n'));
	if (!Number.isInteger(n) || n <= 0) return null;
	const chunks: string[] = [];
	for (let i = 0; i < n; i++) {
		const chunk = get(`feedProfile.${i}`);
		if (chunk === undefined) return null;
		chunks.push(chunk);
	}
	return chunks;
}
