import { chipLabel, topicChips } from './chips';
import {
	assembleHome,
	interleaveRelated,
	interleaveShorts,
	layoutHome,
	pickTakeoutChannels,
	relatedSeeds,
	tvRows,
	withTakeoutChannels,
	type HomeHistoryEntry,
	type HomeItem,
	type HomeRecommendation
} from './home';
import { buildFeed, type FeedContext, type Section } from './shelves';
import { mergeProfiles, type Profile } from './profile';
import {
	orderChannels,
	rank,
	type Candidate,
	type ChannelOrderMode,
	type OrderChannel,
	type RankedItem,
	type RankOptions
} from './rank';
import {
	recordClick,
	recordDontRecommend,
	recordNotInterested,
	recordImpressions,
	recordLike,
	recordWatch,
	type WatchSignal
} from './signals';
import {
	applyHistorySeed,
	buildTakeoutSeed,
	seedFromAppHistory,
	shouldSeedFromHistory,
	type HistoryEntry,
	type TakeoutInput
} from './takeout';
import { frequentBigrams, tokenize } from './topics';
import { emptyProfile, canonicalJson } from './profile';

export type VectorEvent =
	| ({ type: 'watch'; dev: string; now: number } & WatchSignal)
	| { type: 'like'; dev: string; now: number; channelId: string; title: string }
	| { type: 'click'; dev: string; now: number; channelId: string }
	| { type: 'impressions'; dev: string; now: number; channelIds: string[] }
	| {
			type: 'notInterested';
			dev: string;
			now: number;
			videoId: string;
			channelId: string;
			title: string;
	  }
	| { type: 'dontRecommend'; now: number; channelId: string };

export type VectorCase =
	| {
			kind: 'rank';
			input: { profile: Profile; candidates: Candidate[]; options: RankOptions };
	  }
	| {
			kind: 'feed';
			input: { profile: Profile; candidates: Candidate[]; ctx: FeedContext };
	  }
	| {
			kind: 'channelOrder';
			input: {
				profile: Profile;
				channels: OrderChannel[];
				now: number;
				mode: ChannelOrderMode;
			};
	  }
	| { kind: 'merge'; input: { a: Profile; b: Profile } }
	| { kind: 'takeout'; input: { now: number; files: TakeoutInput } }
	| {
			kind: 'historySeed';
			input: {
				profile?: Profile;
				/** Each step is one first-run attempt with the history the app had then. */
				runs: { now: number; history: HistoryEntry[] }[];
			};
	  }
	| {
			kind: 'home';
			input: {
				profile: Profile;
				now: number;
				feed: HomeItem[];
				recommendations: HomeRecommendation[];
				extra?: HomeRecommendation[];
				history: HomeHistoryEntry[];
				groupId?: string;
				topic?: string;
				subscribed?: string[];
				/** Whether the page has a Shorts shelf. */
				shorts: boolean;
			};
	  }
	| {
			kind: 'homeSources';
			input: {
				profile: Profile;
				now: number;
				history: HomeHistoryEntry[];
				/** The related list of each watched video, by video id. */
				related: Record<string, HomeItem[]>;
				subscribed: string[];
				/** The latest uploads of each channel, by channel id. */
				channelVideos: Record<string, HomeItem[]>;
				trending: HomeItem[];
				shortsLists: HomeItem[][];
			};
	  }
	| { kind: 'chips'; input: { profile: Profile; now: number; max?: number } }
	| { kind: 'tokenize'; input: { texts: string[]; corpus?: string[] } }
	| { kind: 'signals'; input: { profile?: Profile; events: VectorEvent[] } };

export interface VectorFile {
	name: string;
	description: string;
	case: VectorCase;
	expected: unknown;
}

/** Runs one vector input through the engine; output is plain JSON. */
export function runVector(c: VectorCase): unknown {
	switch (c.kind) {
		case 'rank':
			return { items: rank(c.input.candidates, c.input.profile, c.input.options) as RankedItem[] };
		case 'channelOrder':
			return {
				ids: orderChannels(c.input.channels, c.input.profile, c.input.now, c.input.mode)
			};
		case 'feed':
			return { sections: buildFeed(c.input.candidates, c.input.profile, c.input.ctx) as Section[] };
		case 'home': {
			const i = c.input;
			const result = assembleHome(i);
			const ids = (items: { videoId: string }[]) => items.map((item) => item.videoId);
			return {
				sections: result.sections,
				titles: result.titles,
				blocks: layoutHome(result.sections, { shorts: i.shorts }).map((b) =>
					b.kind === 'shorts'
						? { kind: 'shorts' }
						: b.kind === 'grid'
							? { kind: 'grid', ids: ids(b.items) }
							: { kind: 'shelf', section: b.section.kind, ids: ids(b.items) }
				),
				rows: tvRows(result.sections, { shorts: i.shorts }).map((r) =>
					r.kind === 'shorts'
						? { kind: 'shorts' }
						: {
								kind: r.kind,
								ids: ids(r.items),
								...(r.kind === 'because' ? { seed: r.seed.videoId } : {}),
								...(r.kind === 'digest' ? { channelId: r.channelId } : {})
							}
				)
			};
		}
		case 'homeSources': {
			const i = c.input;
			const seeds = relatedSeeds(i.history, i.profile, i.now);
			const more = relatedSeeds(i.history, i.profile, i.now, 5, 5);
			const related = interleaveRelated(
				seeds.map((h) => ({ seedVideoId: h.videoId, items: i.related[h.videoId] ?? [] }))
			);
			const picks = pickTakeoutChannels(i.profile, new Set(i.subscribed), i.now);
			const merged = withTakeoutChannels(
				related,
				picks.map((id) => i.channelVideos[id] ?? []),
				i.trending
			);
			return {
				seeds: seeds.map((h) => h.videoId),
				moreSeeds: more.map((h) => h.videoId),
				related: related.map((r) => ({ videoId: r.item.videoId, seed: r.seedVideoId })),
				picks,
				merged: merged.map((r) => ({
					videoId: r.item.videoId,
					source: r.source,
					...(r.seedVideoId ? { seed: r.seedVideoId } : {})
				})),
				shorts: interleaveShorts(i.shortsLists).map((item) => item.videoId)
			};
		}
		case 'merge':
			return { merged: JSON.parse(canonicalJson(mergeProfiles(c.input.a, c.input.b))) };
		case 'takeout': {
			const seed = buildTakeoutSeed(c.input.files, c.input.now);
			return JSON.parse(canonicalJson(seed));
		}
		case 'historySeed': {
			let p = c.input.profile ?? emptyProfile();
			const applied: boolean[] = [];
			for (const run of c.input.runs) {
				const go = run.history.length > 0 && shouldSeedFromHistory(p);
				if (go) p = applyHistorySeed(p, seedFromAppHistory(run.history, run.now), run.now);
				applied.push(go);
			}
			return { applied, profile: JSON.parse(canonicalJson(p)) };
		}
		case 'chips': {
			const chips = topicChips(c.input.profile, c.input.now, c.input.max);
			return { chips, labels: chips.map(chipLabel) };
		}
		case 'tokenize': {
			const bigrams = frequentBigrams(c.input.corpus ?? []);
			return { tokens: c.input.texts.map((t) => tokenize(t, bigrams)) };
		}
		case 'signals': {
			let p = c.input.profile ?? emptyProfile();
			for (const e of c.input.events) {
				if (e.type === 'watch') p = recordWatch(p, e.dev, e.now, e);
				else if (e.type === 'like') p = recordLike(p, e.dev, e.now, e);
				else if (e.type === 'click') p = recordClick(p, e.dev, e.now, e.channelId);
				else if (e.type === 'notInterested') p = recordNotInterested(p, e.dev, e.now, e);
				else if (e.type === 'dontRecommend') p = recordDontRecommend(p, e.now, e.channelId);
				else p = recordImpressions(p, e.dev, e.now, e.channelIds);
			}
			return { profile: JSON.parse(canonicalJson(p)) };
		}
	}
}
