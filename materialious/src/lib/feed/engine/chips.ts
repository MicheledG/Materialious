// Topic chips on Home: the profile's strongest topics, and the filter a chip applies.
import {
	CHIP_MAX,
	CHIP_MIN_CHANNELS,
	CHIP_MIN_TOPICS,
	CHIP_MIN_VIDEOS,
	TOPIC_COMPANION_MIN_SHARE,
	TOPIC_COMPANION_MIN_TITLES
} from './constants';
import { topicSupport, topicWeights, type Profile } from './profile';
import type { Candidate } from './rank';
import { knownBigrams } from './signals';
import { isFillerPair, isWeakTopic, tokenize, words } from './topics';

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Up to CHIP_MAX topic tokens by weight at `now`. Only topics seen in at least CHIP_MIN_VIDEOS
 * watched videos from at least CHIP_MIN_CHANNELS channels qualify. Bigrams come first (by weight,
 * then token), each sharing no word with a stronger one ("fisica quantistica" leaves out
 * "quantistica spiegata"), then unigrams (same order) that are not a word of a chosen bigram. Fewer than
 * CHIP_MIN_TOPICS eligible topics gives no chips.
 */
export function topicChips(profile: Profile, now: number, max = CHIP_MAX): string[] {
	const weights = [...topicWeights(profile, now)].filter(([t]) => {
		if (isWeakTopic(t) || isFillerPair(t)) return false;
		const s = topicSupport(profile, t);
		return s.videos >= CHIP_MIN_VIDEOS && s.channels >= CHIP_MIN_CHANNELS;
	});
	if (weights.length < CHIP_MIN_TOPICS) return [];
	const byWeight = (a: [string, number], b: [string, number]) => b[1] - a[1] || cmpStr(a[0], b[0]);
	const bigrams = weights.filter(([t]) => t.includes(' ')).sort(byWeight);
	const unigrams = weights.filter(([t]) => !t.includes(' ')).sort(byWeight);
	const out: string[] = [];
	const used = new Set<string>();
	for (const [t] of bigrams) {
		if (out.length >= max) break;
		const words = t.split(' ');
		if (words.some((w) => used.has(w))) continue;
		out.push(t);
		for (const w of words) used.add(w);
	}
	for (const [t] of unigrams) {
		if (out.length >= max) break;
		if (!used.has(t)) out.push(t);
	}
	return out;
}

/** `next` with the chips already on screen in the order they had: a chip never moves under a finger. */
export function steadyChips(shown: readonly string[], next: readonly string[]): string[] {
	const kept = shown.filter((chip) => next.includes(chip));
	return [...kept, ...next.filter((chip) => !kept.includes(chip))];
}

/**
 * The word that goes with a topic most often, in the title or the channel's name, among the videos the viewer watched
 * or follows ("formula" for "grand prix"); undefined when none stands out. A short word counts when it holds a digit
 * ("f1").
 */
export function topicCompanion(
	topic: string,
	videos: readonly { title: string; author?: string }[]
): string | undefined {
	const own = topic.split(' ');
	const counts = new Map<string, number>();
	let held = 0;
	for (const { title, author } of videos) {
		const inTitle = words(title);
		if (!` ${inTitle.join(' ')} `.includes(` ${topic} `)) continue;
		held++;
		for (const w of new Set([...inTitle, ...words(author ?? '')])) {
			if (own.includes(w) || /^\p{N}+$/u.test(w) || isWeakTopic(w)) continue;
			if (w.length < 3 && !(w.length === 2 && /\p{N}/u.test(w))) continue;
			counts.set(w, (counts.get(w) ?? 0) + 1);
		}
	}
	const [best] = [...counts].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]));
	if (!best || best[1] < TOPIC_COMPANION_MIN_TITLES) return undefined;
	return best[1] >= held * TOPIC_COMPANION_MIN_SHARE ? best[0] : undefined;
}

/** What to search for a topic: with its companion, so that "grand prix" does not find any prize. */
export function topicQuery(
	topic: string,
	videos: readonly { title: string; author?: string }[]
): string {
	const companion = topicCompanion(topic, videos);
	return companion ? `${topic} ${companion}` : topic;
}

/** Does a video found outside the subscriptions carry the topic's companion too? */
export function carriesCompanion(
	video: { title: string; author?: string },
	companion: string
): boolean {
	return words(`${video.title} ${video.author ?? ''}`).includes(companion);
}

/** The label of a chip: each word with its first letter in capitals. */
export function chipLabel(token: string): string {
	return token
		.split(' ')
		.map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
		.join(' ');
}

/** True when the candidate's title and keywords carry the topic token. */
export function matchesTopic(c: Candidate, topic: string, profile: Profile): boolean {
	return tokenize([c.title, ...(c.keywords ?? [])].join(' '), knownBigrams(profile)).includes(
		topic
	);
}
