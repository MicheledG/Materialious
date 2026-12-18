import {
	DAY_MS,
	HISTORY_SEED_MAX,
	MINUTE_MS,
	TAKEOUT_COMPLETION,
	TAKEOUT_DEVICE,
	TOPIC_CHANNEL_HASHES
} from './constants';
import { channelHash, cloneProfile, decay, emptyProfile, r3, type Profile } from './profile';
import { HtmlHistoryParser, parseHistoryHtml, stripVerb, type HtmlParse } from './htmlHistory';
import { frequentBigrams, tokenize } from './topics';

export interface HistoryEntry {
	videoId: string;
	title: string;
	channelId: string;
	channelName: string;
	/** ms since epoch */
	at: number;
}
export interface SubscriptionEntry {
	channelId: string;
	title: string;
}
export interface LikedEntry {
	videoId: string;
	/** ms since epoch, null when the layout has no timestamp */
	at: number | null;
}

export interface SearchEntry {
	query: string;
	/** ms since epoch */
	at: number;
}
export type SkipReason = 'ad' | 'music' | 'post' | 'removed' | 'shorts' | 'invalid' | 'other';
/** Weight of one search query next to a watch (completion 0.7). */
export const SEARCH_WEIGHT = 0.3;

const CHANNEL_ID = /^UC[\w-]{22}$/;
const VIDEO_ID = /^[\w-]{11}$/;

/* ----------------------------------------------------------------- CSV */

/** RFC 4180 reader: quotes, escaped quotes, CRLF/LF, BOM. Empty lines are skipped. */
export function parseCsv(text: string): string[][] {
	const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	let any = false;
	const endRow = () => {
		row.push(cell);
		if (any || row.length > 1 || row[0] !== '') rows.push(row);
		row = [];
		cell = '';
		any = false;
	};
	for (let i = 0; i < src.length; i++) {
		const ch = src[i];
		if (quoted) {
			if (ch === '"') {
				if (src[i + 1] === '"') {
					cell += '"';
					i++;
				} else quoted = false;
			} else cell += ch;
			continue;
		}
		if (ch === '"') {
			quoted = true;
			any = true;
		} else if (ch === ',') {
			row.push(cell);
			cell = '';
			any = true;
		} else if (ch === '\r') {
			if (src[i + 1] === '\n') i++;
			endRow();
		} else if (ch === '\n') endRow();
		else cell += ch;
	}
	if (cell !== '' || row.length > 0) endRow();
	return rows;
}

function videoIdOfUrl(url: string): string | null {
	const m =
		/[?&]v=([\w-]{11})(?:[&#]|$)/.exec(url) ?? /youtu\.be\/([\w-]{11})(?:[?&#]|$)/.exec(url);
	return m ? m[1] : null;
}
function channelIdOfUrl(url: string): string | null {
	const m = /\/channel\/(UC[\w-]{22})/.exec(url);
	return m ? m[1] : null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

/* ----------------------------------------------------- watch-history.json */

function decodeQuery(url: string): string | null {
	const m = /[?&]search_query=([^&#]*)/.exec(url);
	if (!m) return null;
	try {
		return decodeURIComponent(m[1].replace(/\+/g, ' ')).trim();
	} catch {
		return null;
	}
}

/**
 * Entries of YouTube's JSON history files. Skips ads, YouTube Music, removed
 * videos (no channel), Shorts, posts and anything that is not a watch URL;
 * search entries are returned as searches.
 */
export function parseHistoryJson(text: string): HtmlParse {
	const out: HtmlParse = { watch: [], searches: [], skipped: {} };
	const skip = (r: SkipReason) => (out.skipped[r] = (out.skipped[r] ?? 0) + 1);
	let data: unknown;
	try {
		data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
	} catch {
		return out;
	}
	if (!Array.isArray(data)) return out;
	for (const e of data as Record<string, unknown>[]) {
		if (!e || typeof e !== 'object') continue;
		if (e.header === 'YouTube Music') {
			skip('music');
			continue;
		}
		const details = Array.isArray(e.details) ? (e.details as { name?: unknown }[]) : [];
		if (details.length > 0) {
			skip('ad');
			continue;
		}
		const url = typeof e.titleUrl === 'string' ? e.titleUrl : '';
		const at = typeof e.time === 'string' ? Date.parse(e.time) : NaN;
		const query = decodeQuery(url);
		if (query !== null) {
			if (query !== '' && !Number.isNaN(at)) out.searches.push({ query, at });
			else skip('invalid');
			continue;
		}
		if (url.includes('/shorts/')) {
			skip('shorts');
			continue;
		}
		if (url.includes('/post/')) {
			skip('post');
			continue;
		}
		const videoId = videoIdOfUrl(url);
		const sub = Array.isArray(e.subtitles) ? (e.subtitles as Record<string, unknown>[])[0] : null;
		const channelId = sub && typeof sub.url === 'string' ? channelIdOfUrl(sub.url) : null;
		if (!videoId || Number.isNaN(at)) {
			skip('other');
			continue;
		}
		const title = stripVerb(typeof e.title === 'string' ? e.title : '');
		if (!channelId || title === '' || title === url || /^https?:\/\//.test(title)) {
			skip('removed');
			continue;
		}
		out.watch.push({
			videoId,
			title,
			channelId,
			channelName: typeof sub?.name === 'string' ? sub.name : '',
			at
		});
	}
	out.watch = stripCommonVerb(out.watch);
	return out;
}

/** JSON or HTML, told apart by the first character. */
export function parseHistoryText(text: string): HtmlParse {
	for (let i = 0; i < Math.min(text.length, 64); i++) {
		const ch = text[i];
		if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\ufeff') continue;
		return ch === '<' ? parseHistoryHtml(text) : parseHistoryJson(text);
	}
	return { watch: [], searches: [], skipped: {} };
}

/** Watch entries of a JSON or HTML history text. */
export function parseWatchHistory(text: string): HistoryEntry[] {
	return parseHistoryText(text).watch;
}

function stripCommonVerb(entries: HistoryEntry[]): HistoryEntry[] {
	const channels = new Set(entries.map((e) => e.channelId));
	if (entries.length < 5 || channels.size < 3) return entries;
	const counts = new Map<string, { n: number; ch: Set<string> }>();
	for (const e of entries) {
		const w = e.title.split(' ')[0].toLowerCase();
		const cur = counts.get(w) ?? { n: 0, ch: new Set<string>() };
		cur.n++;
		cur.ch.add(e.channelId);
		counts.set(w, cur);
	}
	for (const [w, c] of [...counts].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
		if (w !== '' && c.n >= entries.length * 0.9 && c.ch.size >= channels.size * 0.9) {
			return entries
				.map((e) => ({ ...e, title: e.title.slice(w.length).trim() }))
				.filter((e) => e.title !== '');
		}
	}
	return entries;
}

/* -------------------------------------------------------- subscriptions.csv */

/** Detects the channel id cell by shape, so any locale header works. */
export function parseSubscriptions(text: string): SubscriptionEntry[] {
	const out: SubscriptionEntry[] = [];
	const seen = new Set<string>();
	for (const row of parseCsv(text)) {
		let channelId: string | null = null;
		for (const cell of row) {
			const c = cell.trim();
			if (CHANNEL_ID.test(c)) {
				channelId = c;
				break;
			}
			const fromUrl = channelIdOfUrl(c);
			if (fromUrl) {
				channelId = fromUrl;
				break;
			}
		}
		if (!channelId || seen.has(channelId)) continue;
		seen.add(channelId);
		const title =
			[...row].reverse().find((c) => {
				const t = c.trim();
				return t !== '' && !CHANNEL_ID.test(t) && !/^https?:\/\//.test(t);
			}) ?? '';
		out.push({ channelId, title: title.trim() });
	}
	return out;
}

/* -------------------------------------------------------- liked videos CSV */

/**
 * Layouts handled, by cell shape: `Video ID,Playlist Video Creation Timestamp`
 * (current), `Video ID,Time Added`-style older files, a watch URL in a cell,
 * a single bare id per row. Header rows in any locale hold no 11-character
 * single-word cell and are skipped.
 */
export function parseLikedVideos(text: string): LikedEntry[] {
	const out: LikedEntry[] = [];
	const seen = new Set<string>();
	for (const row of parseCsv(text)) {
		const cells = row.map((c) => c.trim());
		let videoId: string | null = null;
		for (const c of cells) {
			const fromUrl = videoIdOfUrl(c);
			if (fromUrl) {
				videoId = fromUrl;
				break;
			}
		}
		if (!videoId) videoId = cells.find((c) => VIDEO_ID.test(c) && !ISO_DATE.test(c)) ?? null;
		if (!videoId || seen.has(videoId)) continue;
		seen.add(videoId);
		const date = cells.find((c) => ISO_DATE.test(c));
		const at = date ? Date.parse(date) : NaN;
		out.push({ videoId, at: Number.isNaN(at) ? null : at });
	}
	return out;
}

/* ------------------------------------------------------------------ seed */

export interface TakeoutInput {
	/** JSON or HTML text of the watch history (told apart by the first character). */
	watchHistory?: string;
	/** JSON or HTML text of the search history. */
	searchHistory?: string;
	subscriptions?: string;
	liked?: string;
}
export interface TakeoutParsed {
	watch: HistoryEntry[];
	searches: SearchEntry[];
	subscriptions: SubscriptionEntry[];
	liked: LikedEntry[];
	skipped: Partial<Record<SkipReason, number>>;
}
export interface TakeoutSeed {
	/** Profile holding only the `tk` device entries. */
	profile: Profile;
	subscribedChannelIds: string[];
	likedVideoIds: string[];
	stats: {
		historyEntries: number;
		channels: number;
		subscriptions: number;
		liked: number;
		searches: number;
	};
}

function byAtThenId(a: HistoryEntry, b: HistoryEntry) {
	return a.at - b.at || (a.videoId < b.videoId ? -1 : a.videoId > b.videoId ? 1 : 0);
}
function bySearch(a: SearchEntry, b: SearchEntry) {
	return a.at - b.at || (a.query < b.query ? -1 : a.query > b.query ? 1 : 0);
}

function mergeSkips(into: TakeoutParsed['skipped'], from: TakeoutParsed['skipped']) {
	for (const [k, v] of Object.entries(from) as [SkipReason, number][]) into[k] = (into[k] ?? 0) + v;
}

export function parseTakeoutTexts(input: TakeoutInput): TakeoutParsed {
	const parsed: TakeoutParsed = {
		watch: [],
		searches: [],
		subscriptions: parseSubscriptions(input.subscriptions ?? ''),
		liked: parseLikedVideos(input.liked ?? ''),
		skipped: {}
	};
	for (const text of [input.watchHistory, input.searchHistory]) {
		if (!text) continue;
		const r = parseHistoryText(text);
		parsed.watch.push(...r.watch);
		parsed.searches.push(...r.searches);
		mergeSkips(parsed.skipped, r.skipped);
	}
	return parsed;
}

/** Seed from parsed Takeout data. Duplicate (video, time) entries count once. */
export function seedFromParsed(parsed: TakeoutParsed, now: number): TakeoutSeed {
	const seen = new Set<string>();
	const history = parsed.watch
		.filter((h) => {
			const k = `${h.videoId}@${h.at}`;
			if (seen.has(k)) return false;
			seen.add(k);
			return true;
		})
		.sort(byAtThenId);
	const searches = [...parsed.searches].sort(bySearch);
	const bigrams = frequentBigrams([
		...history.map((h) => h.title),
		...searches.map((s) => s.query)
	]);
	const dev = TAKEOUT_DEVICE;
	const u = Math.floor(now / MINUTE_MS);

	const ch = new Map<string, { n: number; c: number; l: number; lw: number }>();
	const topics = new Map<string, { w: number; videos: number; hashes: number[] }>();
	/** `watchedFrom` is the channel of a history entry; likes and searches add weight only. */
	const addTopics = (title: string, w: number, watchedFrom?: string) => {
		for (const t of tokenize(title, bigrams)) {
			let s = topics.get(t);
			if (!s) topics.set(t, (s = { w: 0, videos: 0, hashes: [] }));
			s.w += w;
			if (watchedFrom !== undefined) {
				s.videos += 1;
				const h = channelHash(watchedFrom);
				if (s.hashes.length < TOPIC_CHANNEL_HASHES && !s.hashes.includes(h)) s.hashes.push(h);
			}
		}
	};
	const slot = (id: string) => {
		let s = ch.get(id);
		if (!s) ch.set(id, (s = { n: 0, c: 0, l: 0, lw: 0 }));
		return s;
	};
	const byVideo = new Map<string, HistoryEntry>();
	for (const h of history) {
		const f = decay(now - h.at);
		const s = slot(h.channelId);
		s.n += f;
		s.c += f * TAKEOUT_COMPLETION;
		s.lw = Math.max(s.lw, Math.floor(h.at / DAY_MS));
		// A video watched again still backs a topic once.
		addTopics(h.title, f * TAKEOUT_COMPLETION, byVideo.has(h.videoId) ? undefined : h.channelId);
		byVideo.set(h.videoId, h);
	}
	for (const q of searches) addTopics(q.query, SEARCH_WEIGHT * decay(now - q.at));
	const likedVideoIds: string[] = [];
	for (const l of parsed.liked) {
		likedVideoIds.push(l.videoId);
		const h = byVideo.get(l.videoId);
		if (!h) continue;
		const f = decay(now - (l.at ?? h.at));
		slot(h.channelId).l += f;
		addTopics(h.title, f);
	}

	const profile = emptyProfile();
	for (const id of [...ch.keys()].sort()) {
		const s = ch.get(id)!;
		profile.channels[id] = { [dev]: [r3(s.n), r3(s.c), r3(s.l), s.lw, u, 0, 0] };
	}
	for (const t of [...topics.keys()].sort()) {
		const s = topics.get(t)!;
		const w = r3(s.w);
		if (w > 0) profile.topics[t] = { [dev]: [w, u, s.videos, ...s.hashes] };
	}
	return {
		profile,
		subscribedChannelIds: parsed.subscriptions.map((s) => s.channelId),
		likedVideoIds,
		stats: {
			historyEntries: history.length,
			channels: ch.size,
			subscriptions: parsed.subscriptions.length,
			liked: parsed.liked.length,
			searches: searches.length
		}
	};
}

export function buildTakeoutSeed(input: TakeoutInput, now: number): TakeoutSeed {
	return seedFromParsed(parseTakeoutTexts(input), now);
}

/** Replace the `tk` entries of `p` with those of the seed (re-import is idempotent). */
export function applyTakeoutSeed(p: Profile, seed: TakeoutSeed): Profile {
	const out = cloneProfile(p);
	const dev = TAKEOUT_DEVICE;
	for (const id of Object.keys(out.channels)) delete out.channels[id][dev];
	for (const t of Object.keys(out.topics)) delete out.topics[t][dev];
	for (const [id, s] of Object.entries(seed.profile.channels)) {
		(out.channels[id] ??= {})[dev] = s[dev];
	}
	for (const [t, devs] of Object.entries(seed.profile.topics)) {
		(out.topics[t] ??= {})[dev] = devs[dev];
	}
	for (const id of Object.keys(out.channels)) {
		if (!Object.keys(out.channels[id]).length) delete out.channels[id];
	}
	for (const t of Object.keys(out.topics))
		if (!Object.keys(out.topics[t]).length) delete out.topics[t];
	return out;
}

/**
 * First-run seed from the app's own watch history, for a profile with no Takeout.
 * Same path as a Takeout: entries decay by watch date, topics come from titles, device `tk`.
 * Only the HISTORY_SEED_MAX most recent entries count (by `at` descending, then videoId).
 */
export function seedFromAppHistory(entries: readonly HistoryEntry[], now: number): TakeoutSeed {
	const recent = [...entries]
		.filter((e) => e.channelId && e.videoId)
		.sort((a, b) => b.at - a.at || (a.videoId < b.videoId ? -1 : a.videoId > b.videoId ? 1 : 0))
		.slice(0, HISTORY_SEED_MAX);
	return seedFromParsed(
		{ watch: recent, searches: [], subscriptions: [], liked: [], skipped: {} },
		now
	);
}

/** True for a profile that never learned anything, was never reset, and was never seeded. */
export function shouldSeedFromHistory(p: Profile): boolean {
	return !p.seeded && (p.epoch ?? 0) === 0 && Object.keys(p.channels).length === 0;
}

/** Applies the seed and marks the profile (in minutes) so the seed runs once. */
export function applyHistorySeed(p: Profile, seed: TakeoutSeed, now: number): Profile {
	const out = applyTakeoutSeed(p, seed);
	out.seeded = Math.max(1, Math.floor(now / MINUTE_MS));
	return out;
}

/* -------------------------------------------------------------- the zip */

export type TakeoutKind = 'watchHistory' | 'subscriptions' | 'liked' | 'history' | 'csv';

const LIKED_NAME = /(liked|piaciut|gradit|gust|aim[eé]s?|favoris|gefallen)/;

/**
 * Shape of a path inside a Takeout zip, in any locale: the folder holding
 * everything has "youtube" in its name; a CSV in a subfolder of it may be the
 * subscriptions (its first column is channel ids: `csv`, decided by content);
 * a JSON or HTML file in a subfolder may be a history (`history`: watch and
 * search entries are told apart by their links). A CSV whose name says
 * "liked" in a language we know is the liked list.
 */
export function classifyTakeoutPath(path: string): TakeoutKind | null {
	if (path.endsWith('/')) return null;
	const segs = path.toLowerCase().split('/');
	const file = segs[segs.length - 1];
	const ext = file.slice(file.lastIndexOf('.') + 1);
	const yt = segs.findIndex((s, i) => i < segs.length - 1 && s.includes('youtube'));
	if (yt < 0 || segs.length - 1 - yt < 1) return null;
	const deep = segs.length - 1 - yt >= 2;
	if (ext === 'csv') {
		if (LIKED_NAME.test(file)) return 'liked';
		return deep ? 'csv' : null;
	}
	if ((ext === 'json' || ext === 'html') && deep) {
		return /^watch-history\./.test(file) ? 'watchHistory' : 'history';
	}
	return null;
}

export interface ZipEntry {
	path: string;
	method: number;
	compressedSize: number;
	size: number;
	offset: number;
}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0;

/** Central directory of a zip (no zip64, no encryption). */
export function listZip(bytes: Uint8Array): ZipEntry[] {
	let eocd = -1;
	for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
		if (u32(bytes, i) === 0x06054b50) {
			eocd = i;
			break;
		}
	}
	if (eocd < 0) throw new Error('Not a zip file');
	const count = u16(bytes, eocd + 10);
	let p = u32(bytes, eocd + 16);
	if (count === 0xffff || p === 0xffffffff) throw new Error('Zip64 archives are not supported');
	const dec = new TextDecoder();
	const out: ZipEntry[] = [];
	for (let n = 0; n < count; n++) {
		if (u32(bytes, p) !== 0x02014b50) throw new Error('Corrupt zip directory');
		const flags = u16(bytes, p + 8);
		const nameLen = u16(bytes, p + 28);
		const extraLen = u16(bytes, p + 30);
		const commentLen = u16(bytes, p + 32);
		if (flags & 1) throw new Error('Encrypted zip entries are not supported');
		out.push({
			path: dec.decode(bytes.subarray(p + 46, p + 46 + nameLen)),
			method: u16(bytes, p + 10),
			compressedSize: u32(bytes, p + 20),
			size: u32(bytes, p + 24),
			offset: u32(bytes, p + 42)
		});
		p += 46 + nameLen + extraLen + commentLen;
	}
	return out;
}

function entryBytes(bytes: Uint8Array, e: ZipEntry): Uint8Array {
	const o = e.offset;
	if (u32(bytes, o) !== 0x04034b50) throw new Error('Corrupt zip entry');
	const start = o + 30 + u16(bytes, o + 26) + u16(bytes, o + 28);
	return bytes.subarray(start, start + e.compressedSize);
}

/** The entry's content as a stream (deflate via the platform's DecompressionStream). */
export function zipEntryStream(bytes: Uint8Array, e: ZipEntry): ReadableStream<Uint8Array> {
	const raw = new Blob([entryBytes(bytes, e) as BlobPart]).stream();
	if (e.method === 0) return raw as ReadableStream<Uint8Array>;
	if (e.method === 8) {
		return raw.pipeThrough(new DecompressionStream('deflate-raw')) as ReadableStream<Uint8Array>;
	}
	throw new Error(`Unsupported zip compression method ${e.method}`);
}

export async function readZipEntry(bytes: Uint8Array, e: ZipEntry): Promise<Uint8Array> {
	return new Uint8Array(await new Response(zipEntryStream(bytes, e)).arrayBuffer());
}

/** JSON is read whole; HTML is parsed block by block as the bytes arrive. */
export async function parseHistoryStream(source: ReadableStream<Uint8Array>): Promise<HtmlParse> {
	const reader = source.getReader();
	const dec = new TextDecoder('utf-8');
	let html: HtmlHistoryParser | null = null;
	let json = '';
	let decided = false;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		const text = dec.decode(value, { stream: true });
		if (!decided) {
			const first = text.trimStart()[0];
			if (first === undefined) continue;
			decided = true;
			if (first === '<') html = new HtmlHistoryParser();
		}
		if (html) html.push(text);
		else json += text;
	}
	const rest = dec.decode();
	if (html) {
		html.push(rest);
		return html.end();
	}
	return parseHistoryJson(json + rest);
}

function firstCellIsChannelId(text: string): boolean {
	return parseCsv(text)
		.slice(0, 3)
		.some((r) => CHANNEL_ID.test((r[0] ?? '').trim()));
}

/** Read the history, subscriptions and liked files of a whole Takeout zip. */
export async function parseTakeoutZip(bytes: Uint8Array): Promise<TakeoutParsed> {
	const parsed: TakeoutParsed = {
		watch: [],
		searches: [],
		subscriptions: [],
		liked: [],
		skipped: {}
	};
	const dec = new TextDecoder('utf-8');
	const seenSub = new Set<string>();
	const seenLiked = new Set<string>();
	for (const e of listZip(bytes)) {
		const kind = classifyTakeoutPath(e.path);
		if (!kind) continue;
		if (kind === 'history' || kind === 'watchHistory') {
			const r = await parseHistoryStream(zipEntryStream(bytes, e));
			parsed.watch.push(...r.watch);
			parsed.searches.push(...r.searches);
			mergeSkips(parsed.skipped, r.skipped);
		} else {
			const text = dec.decode(await readZipEntry(bytes, e));
			if (kind === 'liked') {
				for (const l of parseLikedVideos(text)) {
					if (!seenLiked.has(l.videoId)) {
						seenLiked.add(l.videoId);
						parsed.liked.push(l);
					}
				}
			} else if (firstCellIsChannelId(text)) {
				for (const s of parseSubscriptions(text)) {
					if (!seenSub.has(s.channelId)) {
						seenSub.add(s.channelId);
						parsed.subscriptions.push(s);
					}
				}
			}
		}
	}
	return parsed;
}

/** Pull the files out of a whole Takeout zip, then build the seed. */
export async function importTakeoutZip(bytes: Uint8Array, now: number): Promise<TakeoutSeed> {
	return seedFromParsed(await parseTakeoutZip(bytes), now);
}
