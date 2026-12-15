import { chipLabel, topicChips } from './chips';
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
	| { type: 'impressions'; dev: string; now: number; channelIds: string[] };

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
				else p = recordImpressions(p, e.dev, e.now, e.channelIds);
			}
			return { profile: JSON.parse(canonicalJson(p)) };
		}
	}
}
