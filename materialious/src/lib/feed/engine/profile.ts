import {
	AFFINITY_HALF_LIFE_DAYS,
	AFFINITY_K,
	CHIP_MIN_CHANNELS,
	DAY_MS,
	DISCOVERY_DEFAULT,
	KEYVALUE_CHUNK,
	LIKE_AFFINITY,
	MAX_CHANNELS,
	MAX_PROFILE_BYTES,
	MAX_TOPICS,
	MINUTE_MS
} from './constants';
import { normalizePhrase } from './topics';

export type Priority = 'more' | 'normal' | 'less' | 'never';
/** Last-writer-wins register: [value, writtenAtMs]. */
export type Reg<T> = [T, number];
export interface Group {
	name: string;
	channelIds: string[];
}
/**
 * One device's numbers for one channel, written only by that device:
 * [decayed watch count, decayed completion sum, decayed likes,
 *  lastWatched (days since epoch), updatedAt (minutes since epoch),
 *  impressions, clicks]. The last two are G-counters (merge = max); the
 * first five are an accumulator whose decay reference is updatedAt.
 */
export type ChannelEntry = [number, number, number, number, number, number, number];
/** deviceId -> entry. */
export type ChannelStats = Record<string, ChannelEntry>;
/**
 * One device's numbers for one topic, written only by that device:
 * [decayed weight, updatedAt (minutes since epoch), videos, ...channel hashes].
 * `videos` counts the watched videos that contributed the topic (never decays).
 * Up to TOPIC_CHANNEL_HASHES distinct channelHash values follow it. An entry of two numbers is
 * a legacy one, stored before support was tracked: see topicSupport.
 */
export type TopicEntry = number[];
export interface Prefs {
	priority: Record<string, Reg<Priority>>;
	groups: Record<string, Reg<Group | null>>;
	discovery: Reg<number> | null;
	follow: Record<string, Reg<boolean>>;
	block: Record<string, Reg<boolean>>;
	hiddenVideos: Record<string, Reg<boolean>>;
	hiddenChannels: Record<string, Reg<boolean>>;
}
export interface Profile {
	v: 1;
	/**
	 * Reset epoch, a millisecond timestamp; absent means 0. The higher epoch wins a merge: the
	 * counters and topics of a profile with a lower epoch are discarded. Prefs are not.
	 */
	epoch?: number;
	/**
	 * Minute (since epoch) the app's own watch history seeded this profile; absent means never.
	 * A profile carrying it is not seeded again. Merged by max.
	 */
	seeded?: number;
	channels: Record<string, ChannelStats>;
	/** token -> deviceId -> accumulator. */
	topics: Record<string, Record<string, TopicEntry>>;
	prefs: Prefs;
}

export function emptyProfile(): Profile {
	return {
		v: 1,
		channels: {},
		topics: {},
		prefs: {
			priority: {},
			groups: {},
			discovery: null,
			follow: {},
			block: {},
			hiddenVideos: {},
			hiddenChannels: {}
		}
	};
}

export function cloneProfile(p: Profile): Profile {
	return JSON.parse(JSON.stringify(p)) as Profile;
}

/** Round to 3 decimals, half up. Stored numbers are always rounded. */
export function r3(x: number): number {
	return Math.floor(x * 1000 + 0.5) / 1000;
}
export function round6(x: number): number {
	return Math.floor(x * 1e6 + 0.5) / 1e6;
}

/** 0.5 ^ (ageMs / halfLife). */
export function decay(ageMs: number, halfLifeDays = AFFINITY_HALF_LIFE_DAYS): number {
	if (ageMs <= 0) return 1;
	return Math.pow(0.5, ageMs / (halfLifeDays * DAY_MS));
}

export function channelStats(p: Profile, id: string): ChannelStats {
	return (p.channels[id] ??= {});
}

export interface ChannelView {
	n: number;
	c: number;
	l: number;
	/** ms since epoch, 0 when never. */
	lastWatched: number;
	imp: number;
	clk: number;
}

const NO_VIEW: ChannelView = { n: 0, c: 0, l: 0, lastWatched: 0, imp: 0, clk: 0 };

/** Decayed sums over all devices, as of `now`. */
export function channelView(p: Profile, id: string, now: number): ChannelView {
	const s = p.channels[id];
	if (!s) return NO_VIEW;
	const v: ChannelView = { n: 0, c: 0, l: 0, lastWatched: 0, imp: 0, clk: 0 };
	for (const dev of Object.keys(s).sort()) {
		const [n, c, l, lw, u, imp, clk] = s[dev];
		const f = decay(now - u * MINUTE_MS);
		v.n += n * f;
		v.c += c * f;
		v.l += l * f;
		v.lastWatched = Math.max(v.lastWatched, lw * DAY_MS);
		v.imp += imp;
		v.clk += clk;
	}
	return v;
}

/** Affinity in [0, 1): raw / (raw + K). */
export function affinityNorm(v: ChannelView): number {
	if (v.n <= 0 && v.l <= 0) return 0;
	const avg = v.n > 0 ? Math.min(1, v.c / v.n) : 0;
	const raw = v.n * (0.5 + 0.5 * avg) + LIKE_AFFINITY * v.l;
	return raw / (raw + AFFINITY_K);
}
export function affinityRaw(v: ChannelView): number {
	const avg = v.n > 0 ? Math.min(1, v.c / v.n) : 0;
	return v.n * (0.5 + 0.5 * avg) + LIKE_AFFINITY * v.l;
}

/** Profile-wide Bayesian click-through rate. */
export function meanCtr(p: Profile, now: number): number {
	let clk = 0;
	let imp = 0;
	for (const id of Object.keys(p.channels).sort()) {
		const v = channelView(p, id, now);
		clk += v.clk;
		imp += v.imp;
	}
	return (clk + 1) / (imp + 5);
}

/** Decayed topic weights, as of `now`, summed over devices. */
export function topicWeights(p: Profile, now: number): Map<string, number> {
	const out = new Map<string, number>();
	for (const token of Object.keys(p.topics).sort()) {
		const devs = p.topics[token];
		let w = 0;
		for (const dev of Object.keys(devs).sort()) {
			const [x, u] = devs[dev];
			w += x * decay(now - u * MINUTE_MS);
		}
		if (w > 0) out.set(token, w);
	}
	return out;
}

/** FNV-1a 32 bit over the UTF-8 bytes of a channel id: the compact identity kept in topic entries. */
export function channelHash(channelId: string): number {
	let h = 0x811c9dc5;
	for (const b of new TextEncoder().encode(channelId)) {
		h ^= b;
		h = Math.imul(h, 0x01000193) >>> 0;
	}
	return h >>> 0;
}

export interface TopicSupport {
	videos: number;
	channels: number;
}

/**
 * How widely a topic is backed: watched videos summed over devices, and distinct channels
 * (union of the devices' hashes). A legacy entry has no channel record: it counts ceil(weight)
 * videos (a video adds at most 1 to a weight) and stands for CHIP_MIN_CHANNELS channels, so a
 * profile stored before support was tracked keeps its chips.
 */
export function topicSupport(p: Profile, token: string): TopicSupport {
	const devs = p.topics[token] ?? {};
	let videos = 0;
	let legacy = false;
	const hashes = new Set<number>();
	for (const dev of Object.keys(devs).sort()) {
		const e = devs[dev];
		if (e.length < 3) {
			legacy = true;
			videos += Math.ceil(e[0] - 1e-9);
		} else {
			videos += e[2];
			for (let i = 3; i < e.length; i++) hashes.add(e[i]);
		}
	}
	return { videos, channels: hashes.size + (legacy ? CHIP_MIN_CHANNELS : 0) };
}

/* ---------------------------------------------------------------- prefs */

function regWins<T>(a: Reg<T>, b: Reg<T>): boolean {
	if (a[1] !== b[1]) return a[1] > b[1];
	return canonicalJson(a[0]) >= canonicalJson(b[0]);
}
function mergeRegs<T>(
	a: Record<string, Reg<T>>,
	b: Record<string, Reg<T>>
): Record<string, Reg<T>> {
	const out: Record<string, Reg<T>> = {};
	for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
		const x = a[k];
		const y = b[k];
		out[k] = x && y ? (regWins(x, y) ? x : y) : (x ?? y);
	}
	return out;
}
function setReg<T>(map: Record<string, Reg<T>>, key: string, value: T, now: number) {
	map[key] = [value, now];
}

export function setPriority(p: Profile, channelId: string, priority: Priority, now: number) {
	const out = cloneProfile(p);
	setReg(out.prefs.priority, channelId, priority, now);
	return out;
}
export function setDiscovery(p: Profile, value: number, now: number) {
	const out = cloneProfile(p);
	out.prefs.discovery = [Math.max(0, Math.min(100, Math.round(value))), now];
	return out;
}
export function upsertGroup(p: Profile, id: string, group: Group, now: number) {
	const out = cloneProfile(p);
	setReg(out.prefs.groups, id, { name: group.name, channelIds: [...group.channelIds] }, now);
	return out;
}
export function deleteGroup(p: Profile, id: string, now: number) {
	const out = cloneProfile(p);
	setReg(out.prefs.groups, id, null, now);
	return out;
}
export function setTopicPref(
	p: Profile,
	kind: 'follow' | 'block',
	phrase: string,
	on: boolean,
	now: number
) {
	const out = cloneProfile(p);
	const key = normalizePhrase(phrase);
	if (key !== '') setReg(out.prefs[kind], key, on, now);
	return out;
}
export function setHidden(
	p: Profile,
	kind: 'hiddenVideos' | 'hiddenChannels',
	id: string,
	on: boolean,
	now: number
) {
	const out = cloneProfile(p);
	setReg(out.prefs[kind], id, on, now);
	return out;
}

export function priorityOf(p: Profile, channelId: string): Priority {
	return p.prefs.priority[channelId]?.[0] ?? 'normal';
}
export function discoveryOf(p: Profile): number {
	return p.prefs.discovery?.[0] ?? DISCOVERY_DEFAULT;
}
export function activeGroups(p: Profile): { id: string; name: string; channelIds: string[] }[] {
	return Object.keys(p.prefs.groups)
		.sort()
		.filter((id) => p.prefs.groups[id][0] !== null)
		.map((id) => ({ id, ...(p.prefs.groups[id][0] as Group) }));
}
export function activePhrases(p: Profile, kind: 'follow' | 'block'): string[] {
	return Object.keys(p.prefs[kind])
		.sort()
		.filter((k) => p.prefs[kind][k][0]);
}
export function isHidden(p: Profile, kind: 'hiddenVideos' | 'hiddenChannels', id: string): boolean {
	return p.prefs[kind][id]?.[0] === true;
}

/* ---------------------------------------------------------------- merge */

function mergeChannel(a: ChannelStats, b: ChannelStats): ChannelStats {
	const out: ChannelStats = {};
	for (const d of new Set([...Object.keys(a), ...Object.keys(b)])) {
		const x = a[d];
		const y = b[d];
		if (!(x && y)) {
			out[d] = x ?? y;
			continue;
		}
		const base =
			x[4] !== y[4] ? (x[4] > y[4] ? x : y) : canonicalJson(x) >= canonicalJson(y) ? x : y;
		out[d] = [
			base[0],
			base[1],
			base[2],
			base[3],
			base[4],
			Math.max(x[5], y[5]),
			Math.max(x[6], y[6])
		];
	}
	return out;
}
function mergeTopic(
	a: Record<string, TopicEntry>,
	b: Record<string, TopicEntry>
): Record<string, TopicEntry> {
	const out: Record<string, TopicEntry> = {};
	for (const d of new Set([...Object.keys(a), ...Object.keys(b)])) {
		const x = a[d];
		const y = b[d];
		if (x && y) {
			out[d] = x[1] !== y[1] ? (x[1] > y[1] ? x : y) : canonicalJson(x) >= canonicalJson(y) ? x : y;
		} else out[d] = x ?? y;
	}
	return out;
}

/** Forgets what was learned (counters and topics), keeps the explicit prefs, and starts a new epoch. */
export function resetLearning(p: Profile, now: number): Profile {
	const out = cloneProfile(p);
	out.channels = {};
	out.topics = {};
	out.epoch = Math.max(now, (p.epoch ?? 0) + 1);
	return out;
}

/** Commutative, associative, idempotent merge of two profiles. */
export function mergeProfiles(a: Profile, b: Profile): Profile {
	const out = emptyProfile();
	const ea = a.epoch ?? 0;
	const eb = b.epoch ?? 0;
	const epoch = Math.max(ea, eb);
	if (epoch > 0) out.epoch = epoch;
	const seeded = Math.max(a.seeded ?? 0, b.seeded ?? 0);
	if (seeded > 0) out.seeded = seeded;
	// A side that is behind the winning epoch contributes no counters and no topics.
	const ca = ea === epoch ? a.channels : {};
	const cb = eb === epoch ? b.channels : {};
	const ta = ea === epoch ? a.topics : {};
	const tb = eb === epoch ? b.topics : {};
	for (const id of new Set([...Object.keys(ca), ...Object.keys(cb)])) {
		out.channels[id] = mergeChannel(ca[id] ?? {}, cb[id] ?? {});
	}
	for (const t of new Set([...Object.keys(ta), ...Object.keys(tb)])) {
		out.topics[t] = mergeTopic(ta[t] ?? {}, tb[t] ?? {});
	}
	const pa = a.prefs;
	const pb = b.prefs;
	out.prefs = {
		priority: mergeRegs(pa.priority, pb.priority),
		groups: mergeRegs(pa.groups, pb.groups),
		discovery:
			pa.discovery && pb.discovery
				? regWins(pa.discovery, pb.discovery)
					? pa.discovery
					: pb.discovery
				: (pa.discovery ?? pb.discovery),
		follow: mergeRegs(pa.follow, pb.follow),
		block: mergeRegs(pa.block, pb.block),
		hiddenVideos: mergeRegs(pa.hiddenVideos, pb.hiddenVideos),
		hiddenChannels: mergeRegs(pa.hiddenChannels, pb.hiddenChannels)
	};
	return out;
}

/* ----------------------------------------------------------- serializer */

function sortKeys(x: unknown): unknown {
	if (Array.isArray(x)) return x.map(sortKeys);
	if (x && typeof x === 'object') {
		const out: Record<string, unknown> = {};
		for (const k of Object.keys(x).sort()) out[k] = sortKeys((x as Record<string, unknown>)[k]);
		return out;
	}
	return x;
}

/** JSON with keys sorted by UTF-16 code unit and non-ASCII escaped as \uXXXX. */
export function canonicalJson(x: unknown): string {
	return JSON.stringify(sortKeys(x)).replace(
		/[\u0080-￿]/g,
		(ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')
	);
}

/** Keep the best MAX_CHANNELS channels and MAX_TOPICS topics. */
export function trimProfile(
	p: Profile,
	now: number,
	maxChannels = MAX_CHANNELS,
	maxTopics = MAX_TOPICS
): Profile {
	const out = cloneProfile(p);
	const ids = Object.keys(out.channels);
	if (ids.length > maxChannels) {
		const ranked = ids
			.map((id) => {
				const v = channelView(out, id, now);
				return { id, raw: affinityRaw(v), act: v.imp + v.clk };
			})
			.sort((x, y) => y.raw - x.raw || y.act - x.act || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
		for (const { id } of ranked.slice(maxChannels)) delete out.channels[id];
	}
	const tokens = Object.keys(out.topics);
	if (tokens.length > maxTopics) {
		const w = topicWeights(out, now);
		const ranked = tokens.sort(
			(x, y) => (w.get(y) ?? 0) - (w.get(x) ?? 0) || (x < y ? -1 : x > y ? 1 : 0)
		);
		for (const t of ranked.slice(maxTopics)) delete out.topics[t];
	}
	return out;
}

/** Trim, then shrink by 10 % steps until the canonical JSON fits the budget. */
export function serializeProfile(p: Profile, now: number, maxBytes = MAX_PROFILE_BYTES): string {
	let channels = MAX_CHANNELS;
	let topics = MAX_TOPICS;
	for (;;) {
		const text = canonicalJson(trimProfile(p, now, channels, topics));
		if (text.length <= maxBytes || (channels === 0 && topics === 0)) return text;
		channels = Math.floor(channels * 0.9);
		topics = Math.floor(topics * 0.9);
	}
}

const counter = (x: unknown) => Number.isInteger(x) && (x as number) >= 0;

/** A channel entry as this engine writes it; a damaged copy may hold numbers glued from two entries. */
function isChannelEntry(e: unknown): boolean {
	return (
		Array.isArray(e) &&
		e.length === 7 &&
		e.slice(0, 3).every((x) => Number.isFinite(x) && x >= 0) &&
		e.slice(3).every(counter)
	);
}
function isTopicEntry(e: unknown): boolean {
	return Array.isArray(e) && e.length >= 2 && Number.isFinite(e[0]) && e.slice(1).every(counter);
}
/** The entries that hold, by owner; an owner left with none is dropped. */
function soundEntries<T>(
	map: Record<string, Record<string, T>>,
	sound: (e: unknown) => boolean
): Record<string, Record<string, T>> {
	const out: Record<string, Record<string, T>> = {};
	for (const [key, devs] of Object.entries(map)) {
		const kept = Object.entries(devs ?? {}).filter(([, e]) => sound(e));
		if (kept.length) out[key] = Object.fromEntries(kept);
	}
	return out;
}

export function parseProfile(text: string): Profile {
	const raw = JSON.parse(text) as Partial<Profile> | null;
	if (!raw || raw.v !== 1) return emptyProfile();
	const base = emptyProfile();
	const epoch = typeof raw.epoch === 'number' && raw.epoch > 0 ? { epoch: raw.epoch } : {};
	const seeded = typeof raw.seeded === 'number' && raw.seeded > 0 ? { seeded: raw.seeded } : {};
	return {
		v: 1,
		...epoch,
		...seeded,
		channels: soundEntries(raw.channels ?? {}, isChannelEntry),
		topics: soundEntries(raw.topics ?? {}, isTopicEntry),
		prefs: { ...base.prefs, ...(raw.prefs ?? {}) }
	};
}

/**
 * The server accepts at most 3000 cipher characters per keyValue row, so the
 * blob is stored as rows `feedProfile.0 .. feedProfile.N-1` plus
 * `feedProfile.n` holding N. serializeProfile output is ASCII, so a chunk of
 * KEYVALUE_CHUNK characters is KEYVALUE_CHUNK bytes.
 */
export function splitChunks(text: string, size = KEYVALUE_CHUNK): string[] {
	const out: string[] = [];
	for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
	return out;
}
export function joinChunks(chunks: readonly string[]): string {
	return chunks.join('');
}
