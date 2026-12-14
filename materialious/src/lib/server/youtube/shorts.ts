// A channel's Shorts tab through InnerTube, for when the Invidious in front of
// this server cannot parse it (2.20261114.0 answers every item as a
// `parse-error`: "Missing hash key: secondaryText"). The answer is shaped like
// Invidious's own `shortVideo` item, so the clients read it as they would read
// Invidious's.
//
// Pure: no SvelteKit imports, unit tested with `node --test` (test/channel-shorts.test.ts).

/** The Shorts tab of a channel page, as the web client asks for it. */
export const SHORTS_TAB_PARAMS = 'EgZzaG9ydHPyBgUKA5oBAA%3D%3D';

export interface ShortItem {
	type: 'shortVideo';
	videoId: string;
	title: string;
	author: string;
	authorId: string;
	viewCountText: string;
	videoThumbnails: { quality: string; url: string; width: number; height: number }[];
}

export interface ChannelShorts {
	videos: ShortItem[];
	continuation?: string;
}

export function isChannelId(id: unknown): id is string {
	return typeof id === 'string' && /^UC[\w-]{22}$/.test(id);
}

/** The body of the browse call: the tab, or a continuation of it. */
export function shortsBrowseBody(
	channelId: string,
	continuation?: string
): Record<string, unknown> {
	return continuation
		? { continuation }
		: { browseId: channelId, params: decodeURIComponent(SHORTS_TAB_PARAMS) };
}

type Loose = Record<string, unknown>;
const obj = (x: unknown): Loose | undefined =>
	x && typeof x === 'object' && !Array.isArray(x) ? (x as Loose) : undefined;
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

function selectedTabItems(json: Loose): unknown[] {
	const tabs = list(obj(obj(json.contents)?.twoColumnBrowseResultsRenderer)?.tabs);
	for (const tab of tabs) {
		const renderer = obj(obj(tab)?.tabRenderer);
		if (renderer?.selected === true) {
			return list(obj(obj(renderer.content)?.richGridRenderer)?.contents);
		}
	}
	return [];
}

function continuationItems(json: Loose): unknown[] {
	const out: unknown[] = [];
	for (const action of list(json.onResponseReceivedActions)) {
		const a = obj(obj(action)?.appendContinuationItemsAction);
		out.push(...list(a?.continuationItems));
	}
	return out;
}

function text(x: unknown): string {
	return typeof obj(x)?.content === 'string' ? (obj(x)!.content as string) : '';
}

function toShort(model: Loose, author: string, authorId: string): ShortItem | undefined {
	const command = obj(obj(obj(model.onTap)?.innertubeCommand)?.reelWatchEndpoint);
	const videoId = command?.videoId;
	if (typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId)) return undefined;
	const overlay = obj(model.overlayMetadata);
	const title = text(overlay?.primaryText);
	const views = text(obj(list(obj(overlay?.secondRow)?.metadataParts)[0])?.text);
	const tv = obj(model.thumbnailViewModel);
	const sources = list(obj(obj(tv?.thumbnailViewModel ?? tv)?.image)?.sources);
	const thumbs = sources
		.map((s) => obj(s))
		.filter((s): s is Loose => !!s && typeof s.url === 'string')
		.map((s) => ({
			quality: 'high',
			url: s.url as string,
			width: Number(s.width) || 0,
			height: Number(s.height) || 0
		}));
	return {
		type: 'shortVideo',
		videoId,
		title,
		author,
		authorId,
		viewCountText: views,
		videoThumbnails: thumbs.length
			? thumbs
			: [
					{
						quality: 'high',
						url: `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
						width: 1280,
						height: 720
					}
				]
	};
}

/** Items and the next page's token from a browse answer, the first page's or a continuation's. */
export function parseChannelShorts(json: unknown, channelId: string): ChannelShorts {
	const root = obj(json) ?? {};
	const author = String(
		obj(obj(root.metadata)?.channelMetadataRenderer)?.title ?? obj(root.header)?.title ?? ''
	);
	const raw = continuationItems(root).length ? continuationItems(root) : selectedTabItems(root);
	const videos: ShortItem[] = [];
	let continuation: string | undefined;
	for (const entry of raw) {
		const e = obj(entry);
		const model = obj(obj(obj(e?.richItemRenderer)?.content)?.shortsLockupViewModel);
		if (model) {
			const item = toShort(model, author, channelId);
			if (item) videos.push(item);
			continue;
		}
		const token = obj(
			obj(obj(e?.continuationItemRenderer)?.continuationEndpoint)?.continuationCommand
		)?.token;
		if (typeof token === 'string') continuation = token;
	}
	return continuation ? { videos, continuation } : { videos };
}

/** Remembers answers for a time; a failed or empty one is not remembered. */
export class ShortsCache {
	private readonly entries = new Map<string, { at: number; value: ChannelShorts }>();
	private readonly pending = new Map<string, Promise<ChannelShorts>>();
	private readonly fetchPage: (channelId: string, continuation?: string) => Promise<ChannelShorts>;
	private readonly ttlMs: number;
	private readonly max: number;
	private readonly now: () => number;

	constructor(
		fetchPage: (channelId: string, continuation?: string) => Promise<ChannelShorts>,
		ttlMs = 30 * 60 * 1000,
		max = 300,
		now: () => number = Date.now
	) {
		this.fetchPage = fetchPage;
		this.ttlMs = ttlMs;
		this.max = max;
		this.now = now;
	}

	get(channelId: string, continuation?: string): Promise<ChannelShorts> {
		const key = `${channelId}|${continuation ?? ''}`;
		const hit = this.entries.get(key);
		if (hit && this.now() - hit.at < this.ttlMs) return Promise.resolve(hit.value);
		const running = this.pending.get(key);
		if (running) return running;
		const request = this.fetchPage(channelId, continuation)
			.then((value) => {
				if (value.videos.length) {
					if (this.entries.size >= this.max) {
						const oldest = this.entries.keys().next().value;
						if (oldest !== undefined) this.entries.delete(oldest);
					}
					this.entries.set(key, { at: this.now(), value });
				}
				return value;
			})
			.finally(() => this.pending.delete(key));
		this.pending.set(key, request);
		return request;
	}
}
