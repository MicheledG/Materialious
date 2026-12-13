import { DAY_MS, MINUTE_MS, TAKEOUT_COMPLETION, TAKEOUT_DEVICE } from './constants';
import { cloneProfile, decay, emptyProfile, r3, type Profile } from './profile';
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

const PREFIXES = [
	'watched',
	'hai guardato',
	'visto',
	'has visto',
	'vous avez regarde',
	'angesehen',
	'viewed'
];

function stripKnownPrefix(title: string): string {
	const lower = title.toLowerCase();
	for (const p of PREFIXES) {
		if (lower.startsWith(p + ' ')) return title.slice(p.length + 1).trim();
	}
	return title;
}

/**
 * Entries of YouTube's `watch-history.json`. Skips ads, YouTube Music, removed
 * videos (no channel), Shorts and anything that is not a watch URL. A leading
 * verb of an unknown locale is removed when 90 % of the titles start with the
 * same word.
 */
export function parseWatchHistory(text: string): HistoryEntry[] {
	let data: unknown;
	try {
		data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
	} catch {
		return [];
	}
	if (!Array.isArray(data)) return [];
	const raw: HistoryEntry[] = [];
	for (const e of data as Record<string, unknown>[]) {
		if (!e || typeof e !== 'object') continue;
		if (e.header === 'YouTube Music') continue;
		const details = Array.isArray(e.details) ? (e.details as { name?: unknown }[]) : [];
		if (details.some((d) => typeof d?.name === 'string' && d.name.includes('Google Ads'))) continue;
		const url = typeof e.titleUrl === 'string' ? e.titleUrl : '';
		if (url.includes('/shorts/')) continue;
		const videoId = videoIdOfUrl(url);
		const sub = Array.isArray(e.subtitles) ? (e.subtitles as Record<string, unknown>[])[0] : null;
		const channelId = sub && typeof sub.url === 'string' ? channelIdOfUrl(sub.url) : null;
		const at = typeof e.time === 'string' ? Date.parse(e.time) : NaN;
		if (!videoId || !channelId || Number.isNaN(at)) continue;
		const title = stripKnownPrefix(typeof e.title === 'string' ? e.title : '');
		if (title === '' || title === url || /^https?:\/\//.test(title)) continue;
		raw.push({
			videoId,
			title,
			channelId,
			channelName: typeof sub?.name === 'string' ? sub.name : '',
			at
		});
	}
	return stripCommonVerb(raw);
}

/**
 * Unknown locale: a first word shared by 90 % of the entries and by 90 % of
 * the distinct channels (at least 3) is the "Watched" verb, not a title word.
 */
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
	watchHistory?: string;
	subscriptions?: string;
	liked?: string;
}
export interface TakeoutSeed {
	/** Profile holding only the `tk` device entries. */
	profile: Profile;
	subscribedChannelIds: string[];
	likedVideoIds: string[];
	stats: { historyEntries: number; channels: number; subscriptions: number; liked: number };
}

function byAtThenId(a: HistoryEntry, b: HistoryEntry) {
	return a.at - b.at || (a.videoId < b.videoId ? -1 : a.videoId > b.videoId ? 1 : 0);
}

export function buildTakeoutSeed(input: TakeoutInput, now: number): TakeoutSeed {
	const history = parseWatchHistory(input.watchHistory ?? '').sort(byAtThenId);
	const subs = parseSubscriptions(input.subscriptions ?? '');
	const liked = parseLikedVideos(input.liked ?? '');
	const bigrams = frequentBigrams(history.map((h) => h.title));
	const dev = TAKEOUT_DEVICE;
	const u = Math.floor(now / MINUTE_MS);

	const ch = new Map<string, { n: number; c: number; l: number; lw: number }>();
	const topics = new Map<string, number>();
	const addTopics = (title: string, w: number) => {
		for (const t of tokenize(title, bigrams)) topics.set(t, (topics.get(t) ?? 0) + w);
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
		addTopics(h.title, f * TAKEOUT_COMPLETION);
		byVideo.set(h.videoId, h);
	}
	const likedVideoIds: string[] = [];
	for (const l of liked) {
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
		const w = r3(topics.get(t)!);
		if (w > 0) profile.topics[t] = { [dev]: [w, u] };
	}
	return {
		profile,
		subscribedChannelIds: subs.map((s) => s.channelId),
		likedVideoIds,
		stats: {
			historyEntries: history.length,
			channels: ch.size,
			subscriptions: subs.length,
			liked: liked.length
		}
	};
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

/* -------------------------------------------------------------- the zip */

export type TakeoutKind = 'watchHistory' | 'subscriptions' | 'liked';

/** Folder and file names differ per locale, so match several. */
export function classifyTakeoutPath(path: string): TakeoutKind | null {
	const p = path.toLowerCase();
	if (p.endsWith('/')) return null;
	if (/(^|\/)(playlists?|elenchi)\//.test(p) && p.endsWith('.csv')) {
		return /(liked|piaciut|gradit|gust|aim[eé]s?|favoris|gefallen)/.test(p) ? 'liked' : null;
	}
	if (p.endsWith('.csv') && /(^|\/)(subscriptions|iscrizioni)[^/]*\.csv$/.test(p)) {
		return 'subscriptions';
	}
	if (p.endsWith('.json') && /(^|\/)(history|cronologia)\//.test(p) && !/search|ricerc/.test(p)) {
		return 'watchHistory';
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

/** Inflate with the platform's DecompressionStream (browsers, Node 18+). */
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
	const stream = new Blob([data as BlobPart])
		.stream()
		.pipeThrough(new DecompressionStream('deflate-raw'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZipEntry(bytes: Uint8Array, e: ZipEntry): Promise<Uint8Array> {
	const o = e.offset;
	if (u32(bytes, o) !== 0x04034b50) throw new Error('Corrupt zip entry');
	const start = o + 30 + u16(bytes, o + 26) + u16(bytes, o + 28);
	const raw = bytes.subarray(start, start + e.compressedSize);
	if (e.method === 0) return raw;
	if (e.method === 8) return inflateRaw(raw);
	throw new Error(`Unsupported zip compression method ${e.method}`);
}

/** Pull the three files out of a whole Takeout zip, then build the seed. */
export async function importTakeoutZip(bytes: Uint8Array, now: number): Promise<TakeoutSeed> {
	const dec = new TextDecoder('utf-8');
	const input: TakeoutInput = {};
	const found: Partial<Record<TakeoutKind, ZipEntry>> = {};
	for (const e of listZip(bytes)) {
		const kind = classifyTakeoutPath(e.path);
		if (!kind || found[kind]) continue;
		found[kind] = e;
	}
	for (const [kind, e] of Object.entries(found) as [TakeoutKind, ZipEntry][]) {
		input[kind] = dec.decode(await readZipEntry(bytes, e));
	}
	return buildTakeoutSeed(input, now);
}
