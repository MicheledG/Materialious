import {
	BECAUSE_MAX_ITEMS,
	BECAUSE_MIN_ITEMS,
	BECAUSE_SEED_MIN_COMPLETION,
	BECAUSE_SHELVES,
	CONTINUE_END_SECONDS,
	CONTINUE_LIMIT,
	CONTINUE_MAX,
	CHANNEL_CAP,
	CONTINUE_MIN,
	CONTINUE_MIN_SECONDS,
	CTR_PRIOR_CLICKS,
	CTR_PRIOR_IMPRESSIONS,
	DAY_MS,
	DEFAULT_LIMIT,
	DIGEST_MAX_ITEMS,
	DIGEST_MAX_SHELVES,
	DIGEST_MIN_UPLOADS,
	DIGEST_WINDOW_DAYS,
	EXPLORE_MAX_ITEMS,
	EXPLORE_MIN_DISCOVERY,
	EXPLORE_MIN_ITEMS
} from './constants';
import { matchesTopic } from './chips';
import {
	activeGroups,
	channelView,
	discoveryOf,
	isHidden,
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
	watchedSeconds: number;
	remainingSeconds: number;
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
	/** A topic chip: only candidates carrying this topic token, ranked as a group is. */
	topic?: string;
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
/** Started enough to go back to, and not finished. */
const toContinue = (p: PartialWatch) =>
	(p.progress >= CONTINUE_MIN || p.watchedSeconds >= CONTINUE_MIN_SECONDS) &&
	(p.progress < CONTINUE_MAX || p.remainingSeconds >= CONTINUE_END_SECONDS);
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

	// A topic chip asks for that topic alone.
	const continueItems: ShelfItem[] = (ctx.topic ? [] : (ctx.partial ?? []))
		.filter(
			(p) =>
				toContinue(p) &&
				priorityOf(profile, p.channelId) !== 'never' &&
				!isHidden(profile, 'hiddenVideos', p.videoId) &&
				!isHidden(profile, 'hiddenChannels', p.channelId) &&
				(!groupSet || groupSet.has(p.channelId))
		)
		.sort((a, b) => b.at - a.at || cmpStr(a.videoId, b.videoId))
		.slice(0, CONTINUE_LIMIT)
		.map((p) => ({ videoId: p.videoId, channelId: p.channelId, reason: 'continue', score: 0 }));
	if (continueItems.length > 0) sections.push({ kind: 'continue', items: continueItems });
	const continueIds = new Set(continueItems.map((i) => i.videoId));
	let pool = candidates.filter((c) => !continueIds.has(c.videoId));

	if (ctx.topic) {
		const topical = pool.filter((c) => matchesTopic(c, ctx.topic!, profile));
		const items = rank(topical, profile, { ...ctx, discovery, asked: true }).map(toItem);
		sections.push({ kind: 'group', groupId: `topic:${ctx.topic}`, items });
		return sections;
	}

	if (group && ctx.groupId) {
		const items = rank(pool, profile, { ...ctx, discovery, asked: true }).map(toItem);
		sections.push({ kind: 'group', groupId: ctx.groupId, items });
		return sections;
	}

	// Digest: a prolific channel the user rarely clicks becomes one shelf.
	const kept = filterCandidates(pool, profile, ctx);
	const mean = meanCtr(profile, now);
	const recent = new Map<string, Candidate[]>();
	const followedIds = new Set(ctx.subscribed ?? []);
	for (const c of kept) {
		// A shelf of its own is for a channel the viewer follows.
		if (c.source !== 'subscription' && !followedIds.has(c.channelId)) continue;
		if (c.publishedMs === null) continue;
		if (c.publishedMs > now || now - c.publishedMs > DIGEST_WINDOW_DAYS * DAY_MS) continue;
		const list = recent.get(c.channelId) ?? [];
		list.push(c);
		recent.set(c.channelId, list);
	}
	const qualified: { channelId: string; volume: number; list: Candidate[] }[] = [];
	for (const channelId of [...recent.keys()].sort()) {
		const list = recent.get(channelId)!;
		if (list.length < DIGEST_MIN_UPLOADS) continue;
		if (priorityOf(profile, channelId) === 'more') continue;
		const v = channelView(profile, channelId, now);
		const ctr = (v.clk + CTR_PRIOR_CLICKS) / (v.imp + CTR_PRIOR_IMPRESSIONS);
		// Cold start: a channel never shown yet has the prior CTR, which is never below the mean.
		// Volume alone decides then: it would take more than the cap of the first slots.
		const coldFlood = v.imp === 0 && list.length > CHANNEL_CAP;
		if (!coldFlood && !(ctr < mean)) continue;
		qualified.push({ channelId, volume: list.length, list });
	}
	// At most DIGEST_MAX_SHELVES shelves per page, busiest channels first; the other qualifying
	// channels keep their videos in the ranking, where the per-channel cap spreads them over later pages.
	qualified.sort((a, b) => b.volume - a.volume || cmpStr(a.channelId, b.channelId));
	const digests: Section[] = [];
	const digestIds = new Set<string>();
	for (const { channelId, list } of qualified.slice(0, DIGEST_MAX_SHELVES)) {
		const scored = new Map(scoreCandidates(list, profile, now, ctx).map((s) => [s.c.videoId, s]));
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
	// A list cut short by the per-channel cap sends what the capped channels still hold to their
	// digest shelf, newest first, rather than breaking the cap or losing it.
	if (ranked.length < (ctx.limit ?? DEFAULT_LIMIT)) {
		const taken = new Map<string, number>();
		for (const r of ranked) taken.set(r.channelId, (taken.get(r.channelId) ?? 0) + 1);
		const inList = new Set(ranked.map((r) => r.videoId));
		const overflow = new Map<string, Candidate[]>();
		for (const c of filterCandidates(pool, profile, ctx)) {
			if (c.source !== 'subscription' && !followedIds.has(c.channelId)) continue;
			if (inList.has(c.videoId) || (taken.get(c.channelId) ?? 0) < CHANNEL_CAP) continue;
			const list = overflow.get(c.channelId) ?? [];
			list.push(c);
			overflow.set(c.channelId, list);
		}
		for (const channelId of [...overflow.keys()].sort()) {
			const list = overflow.get(channelId)!;
			const scored = new Map(scoreCandidates(list, profile, now, ctx).map((x) => [x.c.videoId, x]));
			const existing = digests.find((d) => d.kind === 'digest' && d.channelId === channelId) as
				Extract<Section, { kind: 'digest' }> | undefined;
			// One stray item is not a shelf; it waits for a later page.
			if (!existing && list.length < 2) continue;
			// A new shelf needs a free place under the page cap.
			if (!existing && digests.length >= DIGEST_MAX_SHELVES) continue;
			const items = [
				...(existing?.items ?? []),
				...list.map((c) => ({
					videoId: c.videoId,
					channelId,
					reason: scored.get(c.videoId)!.reason,
					score: scored.get(c.videoId)!.rel
				}))
			];
			const byId = new Map(candidates.map((c) => [c.videoId, c.publishedMs ?? 0]));
			items.sort(
				(a, b) =>
					(byId.get(b.videoId) ?? 0) - (byId.get(a.videoId) ?? 0) || cmpStr(a.videoId, b.videoId)
			);
			const section: Section = {
				kind: 'digest',
				channelId,
				items: items.slice(0, DIGEST_MAX_ITEMS)
			};
			if (existing) digests[digests.indexOf(existing)] = section;
			else digests.push(section);
		}
	}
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
