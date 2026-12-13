import {
	BECAUSE_MAX_ITEMS,
	BECAUSE_MIN_ITEMS,
	BECAUSE_SEED_MIN_COMPLETION,
	BECAUSE_SHELVES,
	CONTINUE_LIMIT,
	CONTINUE_MAX,
	CONTINUE_MIN,
	CTR_PRIOR_CLICKS,
	CTR_PRIOR_IMPRESSIONS,
	DAY_MS,
	DIGEST_MAX_ITEMS,
	DIGEST_MIN_UPLOADS,
	DIGEST_WINDOW_DAYS,
	EXPLORE_MAX_ITEMS,
	EXPLORE_MIN_DISCOVERY,
	EXPLORE_MIN_ITEMS
} from './constants';
import {
	activeGroups,
	channelView,
	discoveryOf,
	meanCtr,
	priorityOf,
	type Profile
} from './profile';
import {
	filterCandidates,
	rank,
	scoreCandidates,
	type Candidate,
	type RankedItem,
	type RankOptions
} from './rank';

export interface PartialWatch {
	videoId: string;
	title: string;
	channelId: string;
	/** fraction watched, [0, 1] */
	progress: number;
	/** ms since epoch of the last watch */
	at: number;
}
export interface RecentWatch {
	videoId: string;
	title: string;
	channelId: string;
	at: number;
	completion: number;
}
export interface FeedContext extends RankOptions {
	partial?: PartialWatch[];
	recentWatches?: RecentWatch[];
}

export interface ShelfItem {
	videoId: string;
	channelId: string;
	reason: string;
	score: number;
}
export type Section =
	| { kind: 'continue'; items: ShelfItem[] }
	| { kind: 'forYou'; items: ShelfItem[] }
	| { kind: 'group'; groupId: string; items: ShelfItem[] }
	| { kind: 'because'; seed: { videoId: string; title: string }; items: ShelfItem[] }
	| { kind: 'digest'; channelId: string; items: ShelfItem[] }
	| { kind: 'explore'; items: ShelfItem[] };

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const toItem = (r: RankedItem): ShelfItem => ({
	videoId: r.videoId,
	channelId: r.channelId,
	reason: r.reason,
	score: r.score
});

export function buildFeed(
	candidates: readonly Candidate[],
	profile: Profile,
	ctx: FeedContext
): Section[] {
	const now = ctx.now;
	const discovery = ctx.discovery ?? discoveryOf(profile);
	const sections: Section[] = [];
	const group = ctx.groupId ? activeGroups(profile).find((g) => g.id === ctx.groupId) : undefined;
	const groupSet = group ? new Set(group.channelIds) : null;

	const continueItems: ShelfItem[] = (ctx.partial ?? [])
		.filter(
			(p) =>
				p.progress >= CONTINUE_MIN &&
				p.progress < CONTINUE_MAX &&
				priorityOf(profile, p.channelId) !== 'never' &&
				(!groupSet || groupSet.has(p.channelId))
		)
		.sort((a, b) => b.at - a.at || cmpStr(a.videoId, b.videoId))
		.slice(0, CONTINUE_LIMIT)
		.map((p) => ({ videoId: p.videoId, channelId: p.channelId, reason: 'continue', score: 0 }));
	if (continueItems.length > 0) sections.push({ kind: 'continue', items: continueItems });
	const continueIds = new Set(continueItems.map((i) => i.videoId));
	let pool = candidates.filter((c) => !continueIds.has(c.videoId));

	if (group && ctx.groupId) {
		const items = rank(pool, profile, { ...ctx, discovery }).map(toItem);
		sections.push({ kind: 'group', groupId: ctx.groupId, items });
		return sections;
	}

	// Digest: a prolific channel the user rarely clicks becomes one shelf.
	const kept = filterCandidates(pool, profile, ctx);
	const mean = meanCtr(profile, now);
	const recent = new Map<string, Candidate[]>();
	for (const c of kept) {
		if (c.publishedMs === null) continue;
		if (c.publishedMs > now || now - c.publishedMs > DIGEST_WINDOW_DAYS * DAY_MS) continue;
		const list = recent.get(c.channelId) ?? [];
		list.push(c);
		recent.set(c.channelId, list);
	}
	const digests: Section[] = [];
	const digestIds = new Set<string>();
	for (const channelId of [...recent.keys()].sort()) {
		const list = recent.get(channelId)!;
		if (list.length < DIGEST_MIN_UPLOADS) continue;
		if (priorityOf(profile, channelId) === 'more') continue;
		const v = channelView(profile, channelId, now);
		const ctr = (v.clk + CTR_PRIOR_CLICKS) / (v.imp + CTR_PRIOR_IMPRESSIONS);
		if (!(ctr < mean)) continue;
		const scored = new Map(scoreCandidates(list, profile, now).map((s) => [s.c.videoId, s]));
		const items = [...list]
			.sort((a, b) => (b.publishedMs ?? 0) - (a.publishedMs ?? 0) || cmpStr(a.videoId, b.videoId))
			.slice(0, DIGEST_MAX_ITEMS)
			.map((c) => ({
				videoId: c.videoId,
				channelId,
				reason: scored.get(c.videoId)!.reason,
				score: scored.get(c.videoId)!.rel
			}));
		for (const c of list) digestIds.add(c.videoId);
		digests.push({ kind: 'digest', channelId, items });
	}
	pool = pool.filter((c) => !digestIds.has(c.videoId));

	let ranked = rank(pool, profile, { ...ctx, discovery });
	const because: Section[] = [];
	const seeds = [...(ctx.recentWatches ?? [])]
		.filter((w) => w.completion >= BECAUSE_SEED_MIN_COMPLETION)
		.sort((a, b) => b.at - a.at || cmpStr(a.videoId, b.videoId));
	for (const seed of seeds) {
		if (because.length >= BECAUSE_SHELVES) break;
		const items = ranked.filter((r) => r.reason === `because:${seed.videoId}`);
		if (items.length < BECAUSE_MIN_ITEMS) continue;
		const taken = items.slice(0, BECAUSE_MAX_ITEMS);
		const ids = new Set(taken.map((t) => t.videoId));
		ranked = ranked.filter((r) => !ids.has(r.videoId));
		because.push({
			kind: 'because',
			seed: { videoId: seed.videoId, title: seed.title },
			items: taken.map(toItem)
		});
	}

	let explore: Section | null = null;
	if (discovery >= EXPLORE_MIN_DISCOVERY) {
		const items = ranked
			.filter((r) => r.pool === 'explore' && (r.reason === 'explore' || r.reason === 'trending'))
			.slice(0, EXPLORE_MAX_ITEMS);
		if (items.length >= EXPLORE_MIN_ITEMS) {
			const ids = new Set(items.map((t) => t.videoId));
			ranked = ranked.filter((r) => !ids.has(r.videoId));
			explore = { kind: 'explore', items: items.map(toItem) };
		}
	}

	sections.push({ kind: 'forYou', items: ranked.map(toItem) });
	sections.push(...because, ...digests);
	if (explore) sections.push(explore);
	return sections;
}
