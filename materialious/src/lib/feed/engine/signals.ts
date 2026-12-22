import {
	DAY_MS,
	IMPRESSION_MIN_MS,
	IMPRESSION_MIN_RATIO,
	LIKE_TOPIC_WEIGHT,
	MINUTE_MS,
	NOT_INTERESTED_TOPIC_PENALTY,
	NOT_INTERESTED_TOPIC_SHARE,
	TOPIC_CHANNEL_HASHES,
	WATCH_MIN_SECONDS
} from './constants';
import {
	channelStats,
	channelHash,
	cloneProfile,
	decay,
	priorityOf,
	r3,
	setHidden,
	setPriority,
	topicWeights,
	type ChannelEntry,
	type Priority,
	type Profile,
	type TopicEntry
} from './profile';
import { tokenize } from './topics';

const minutes = (ms: number) => Math.floor(ms / MINUTE_MS);

/** Bigram tokens (containing a space) already present in the profile. */
export function knownBigrams(p: Profile): Set<string> {
	const out = new Set<string>();
	for (const t of Object.keys(p.topics)) if (t.includes(' ')) out.add(t);
	return out;
}

/**
 * Adds weight to a topic. `watchedFrom` is the channel of a watched video: it adds one to the
 * topic's video count and its hash to the channel set. A like or a search adds weight only.
 */
export function addTopicWeight(
	p: Profile,
	dev: string,
	token: string,
	weight: number,
	now: number,
	watchedFrom?: string
) {
	const devs = (p.topics[token] ??= {});
	const cur: TopicEntry | undefined = devs[dev];
	const f = cur ? decay(now - cur[1] * MINUTE_MS) : 1;
	// A legacy entry becomes a tracked one from its own lower bound.
	const videos = cur ? (cur.length < 3 ? Math.ceil(cur[0] - 1e-9) : cur[2]) : 0;
	const hashes = cur && cur.length >= 3 ? cur.slice(3) : [];
	if (watchedFrom !== undefined) {
		const h = channelHash(watchedFrom);
		if (hashes.length < TOPIC_CHANNEL_HASHES && !hashes.includes(h)) hashes.push(h);
	}
	devs[dev] = [
		r3((cur ? cur[0] * f : 0) + weight),
		minutes(now),
		videos + (watchedFrom !== undefined ? 1 : 0),
		...hashes
	];
}

function bumpAffinity(
	p: Profile,
	dev: string,
	channelId: string,
	now: number,
	dn: number,
	dc: number,
	dl: number,
	watchedAt: number | null
) {
	const s = channelStats(p, channelId);
	const cur: ChannelEntry | undefined = s[dev];
	const f = cur ? decay(now - cur[4] * MINUTE_MS) : 1;
	const lw = Math.max(cur ? cur[3] : 0, watchedAt === null ? 0 : Math.floor(watchedAt / DAY_MS));
	s[dev] = [
		r3((cur ? cur[0] * f : 0) + dn),
		r3((cur ? cur[1] * f : 0) + dc),
		r3((cur ? cur[2] * f : 0) + dl),
		lw,
		minutes(now),
		cur ? cur[5] : 0,
		cur ? cur[6] : 0
	];
}

export interface WatchSignal {
	channelId: string;
	title: string;
	keywords?: string[];
	watchedSeconds: number;
	durationSeconds: number;
}

/** completion = watched / duration, capped at 1. null when the watch is ignored. */
export function completionOf(watchedSeconds: number, durationSeconds: number): number | null {
	if (!(durationSeconds > 0) || !(watchedSeconds >= WATCH_MIN_SECONDS)) return null;
	return Math.min(1, watchedSeconds / durationSeconds);
}

export function recordWatch(p: Profile, dev: string, now: number, w: WatchSignal): Profile {
	const completion = completionOf(w.watchedSeconds, w.durationSeconds);
	if (completion === null || !w.channelId) return p;
	const out = cloneProfile(p);
	bumpAffinity(out, dev, w.channelId, now, 1, completion, 0, now);
	const tokens = tokenize([w.title, ...(w.keywords ?? [])].join(' '), knownBigrams(out));
	for (const t of tokens) addTopicWeight(out, dev, t, completion, now, w.channelId);
	return out;
}

export function recordLike(
	p: Profile,
	dev: string,
	now: number,
	like: { channelId: string; title: string }
): Profile {
	const out = cloneProfile(p);
	bumpAffinity(out, dev, like.channelId, now, 0, 0, 1, null);
	for (const t of tokenize(like.title, knownBigrams(out))) {
		addTopicWeight(out, dev, t, LIKE_TOPIC_WEIGHT, now);
	}
	return out;
}

export interface NotInterestedSignal {
	videoId: string;
	channelId: string;
	title: string;
	keywords?: string[];
}

/**
 * "Not interested" in a video: the video is hidden, the channel is pushed down a step (anything above Less
 * often becomes Less often; a second one on a channel already there makes it Never on Home), and every topic
 * of the title the profile already knows loses NOT_INTERESTED_TOPIC_SHARE of its weight, and at least
 * NOT_INTERESTED_TOPIC_PENALTY, on this device. A
 * topic the profile has never seen is left alone: there is nothing to take weight from.
 */
export function recordNotInterested(
	p: Profile,
	dev: string,
	now: number,
	v: NotInterestedSignal
): Profile {
	let out = setHidden(p, 'hiddenVideos', v.videoId, true, now);
	if (v.channelId) {
		const before = priorityOf(out, v.channelId);
		out = setPriority(
			out,
			v.channelId,
			before === 'normal' || before === 'more' ? 'less' : 'never',
			now
		);
	}
	const tokens = tokenize([v.title, ...(v.keywords ?? [])].join(' '), knownBigrams(out));
	const weights = topicWeights(out, now);
	for (const t of tokens)
		if (out.topics[t])
			addTopicWeight(
				out,
				dev,
				t,
				-Math.max(NOT_INTERESTED_TOPIC_PENALTY, NOT_INTERESTED_TOPIC_SHARE * (weights.get(t) ?? 0)),
				now
			);
	return out;
}

/**
 * "Don't recommend channel": the channel is Never on Home at once, and listed among the hidden channels so
 * that "reset hidden channels" brings it back.
 */
export function recordDontRecommend(p: Profile, now: number, channelId: string): Profile {
	if (!channelId) return p;
	return setPriority(setHidden(p, 'hiddenChannels', channelId, true, now), channelId, 'never', now);
}

/** Takes back a "Not interested": the video shows again, the channel returns to `before`, the topics get their weight back. */
export function undoNotInterested(
	p: Profile,
	dev: string,
	now: number,
	v: NotInterestedSignal,
	before: Priority
): Profile {
	let out = setHidden(p, 'hiddenVideos', v.videoId, false, now);
	if (v.channelId) out = setPriority(out, v.channelId, before, now);
	const tokens = tokenize([v.title, ...(v.keywords ?? [])].join(' '), knownBigrams(out));
	const weights = topicWeights(out, now);
	// The share was taken from the weight before: what is left is (1 - share) of it.
	const back = NOT_INTERESTED_TOPIC_SHARE / (1 - NOT_INTERESTED_TOPIC_SHARE);
	for (const t of tokens)
		if (out.topics[t])
			addTopicWeight(
				out,
				dev,
				t,
				Math.max(NOT_INTERESTED_TOPIC_PENALTY, back * (weights.get(t) ?? 0)),
				now
			);
	return out;
}

function counter(p: Profile, dev: string, channelId: string, now: number): ChannelEntry {
	const s = channelStats(p, channelId);
	return (s[dev] ??= [0, 0, 0, 0, minutes(now), 0, 0]);
}

export function recordClick(p: Profile, dev: string, now: number, channelId: string): Profile {
	const out = cloneProfile(p);
	counter(out, dev, channelId, now)[6] += 1;
	return out;
}

/** One entry per counted impression. */
export function recordImpressions(
	p: Profile,
	dev: string,
	now: number,
	channelIds: readonly string[]
): Profile {
	if (channelIds.length === 0) return p;
	const out = cloneProfile(p);
	for (const id of channelIds) counter(out, dev, id, now)[5] += 1;
	return out;
}

/**
 * Impression state machine. Feed it visibility reports; a card counts once per
 * session when it has been at least IMPRESSION_MIN_RATIO visible for
 * IMPRESSION_MIN_MS without interruption.
 */
export class ImpressionTracker {
	private since = new Map<string, number>();
	private counted = new Set<string>();

	/** Returns true when this report completes an impression. */
	report(videoId: string, ratio: number, nowMs: number): boolean {
		if (this.counted.has(videoId)) return false;
		if (ratio < IMPRESSION_MIN_RATIO) {
			this.since.delete(videoId);
			return false;
		}
		const start = this.since.get(videoId);
		if (start === undefined) {
			this.since.set(videoId, nowMs);
			return false;
		}
		if (nowMs - start >= IMPRESSION_MIN_MS) {
			this.since.delete(videoId);
			this.counted.add(videoId);
			return true;
		}
		return false;
	}
}
