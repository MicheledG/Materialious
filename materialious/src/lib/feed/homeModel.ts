// What Home does with the engine, without stores or the network, so it runs under `node --test`.
import { isShortItem } from '../filtering/shorts.js';
import { splitChunks } from './engine/profile.js';
import type { Candidate, Source } from './engine/rank.js';
import type { Section, ShelfItem } from './engine/shelves.js';

interface LooseItem {
	videoId?: string;
	title?: string;
	authorId?: string;
	type?: string;
	lengthSeconds?: number;
	published?: number | string;
	liveNow?: boolean;
	isUpcoming?: boolean;
}

/** A video of the subscription feed or a related / trending / popular list as an engine candidate. */
export function toCandidate(
	item: LooseItem,
	source: Source,
	seedVideoId?: string
): Candidate | undefined {
	if (!item.videoId || !item.authorId) return undefined;
	const published = typeof item.published === 'number' && item.published > 0 ? item.published : 0;
	const length = item.lengthSeconds ?? 0;
	const feedItem = source === 'subscription' || source === 'takeoutChannel';
	return {
		videoId: item.videoId,
		title: item.title ?? '',
		channelId: item.authorId,
		publishedMs: published ? published * 1000 : null,
		lengthSeconds: length,
		isLive: item.liveNow === true || item.isUpcoming === true || item.type === 'stream',
		// A related item does not say it is a Short; a video of a minute or less is taken for one.
		isShort: feedItem
			? isShortItem(item)
			: item.type === 'shortVideo' || (length >= 1 && length <= 60),
		source,
		...(seedVideoId ? { seedVideoId } : {})
	};
}

export type Block =
	| { kind: 'grid'; items: ShelfItem[] }
	| {
			kind: 'shelf';
			section:
				| Exclude<Section, { kind: 'forYou' | 'group' | 'continue' }>
				| Extract<Section, { kind: 'continue' }>;
			items: ShelfItem[];
	  };

/**
 * The page order: Continue, the top of For you, the shelves (Because you watched, digests, Explore),
 * then the rest of For you. The engine returns For you whole; the shelves would sit below a hundred cards.
 */
/** Items of For you shown before the first shelf. */
export const HOME_HEAD = 8;

export function layoutSections(sections: readonly Section[], head = HOME_HEAD): Block[] {
	const blocks: Block[] = [];
	const main = sections.filter((s) => s.kind === 'forYou' || s.kind === 'group');
	const items = main.flatMap((s) => s.items);
	for (const s of sections)
		if (s.kind === 'continue' && s.items.length)
			blocks.push({ kind: 'shelf', section: s, items: s.items });
	if (items.length) blocks.push({ kind: 'grid', items: items.slice(0, head) });
	for (const s of sections) {
		if (s.kind === 'because' || s.kind === 'digest' || s.kind === 'explore')
			if (s.items.length) blocks.push({ kind: 'shelf', section: s, items: s.items });
	}
	if (items.length > head) blocks.push({ kind: 'grid', items: items.slice(head) });
	return blocks;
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
