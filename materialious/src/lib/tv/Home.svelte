<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { getChannelContent, getFeed, getSubscriptions, getTrending } from '#lib/api/index';
	import { isItemFiltered } from '#lib/filtering/index';
	import { extractUniqueId, type FeedItems } from '#lib/feed';
	import { activeProfileIdStore } from '#lib/profiles/store';
	import { get } from 'svelte/store';
	import { interfaceHideShorts } from '#lib/store';
	import { isHidden } from '#lib/feed/engine/profile';
	import {
		buildHome,
		forgetSources,
		loadSources,
		loadSubscribedIds,
		loadTopicSources,
		type HomeSources,
		type KnownVideo
	} from '#lib/feed/homeData';
	import { noteShown } from '#lib/feed/feedActions';
	import { interleaveShorts, SHORTS_CHANNELS, TV_ROW_LIMIT, tvRows } from '#lib/feed/engine/home';
	import { chipLabel, steadyChips, topicChips } from '#lib/feed/engine/chips';
	import { feedProfileStore, syncProfile } from '#lib/feed/profileStore';
	import { GUEST_PROFILE_ID } from '#lib/profiles/credentialKeys';
	import Avatar from './Avatar.svelte';
	import Card from './Card.svelte';
	import Status from './Status.svelte';
	import Tabs from './Tabs.svelte';
	import Thumb from './Thumb.svelte';
	import { toItem, type TvItem } from './items';
	import { openItem } from './open';
	import { setOffset } from './scroll';
	import { currentScreen, registerBack, stack } from './nav';
	import { afterFeedUpdate } from './feedWatch';
	import { changedShare, isStale, refreshPlacement, reportResume, watchResume } from './resume';

	type Row = { id: string; title: string; items: TvItem[] };

	let rows = $state<Row[]>([]);
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');
	let hero = $state<TvItem | undefined>();
	let body: HTMLElement | undefined = $state();
	let scrolled = $state(false);
	let heroTimer: ReturnType<typeof setTimeout> | undefined;
	let shownTimer: ReturnType<typeof setTimeout> | undefined;

	const guest = $derived($activeProfileIdStore === GUEST_PROFILE_ID);

	// Home is the feed engine's sections: Continue, For you, the shelves it builds (Because you watched,
	// digests, Explore). The subscription feed paints first; the recommendation sources join when they arrive.
	let feedList: FeedItems = [];
	let sources: HomeSources | undefined;
	let reasons: Record<string, string> = {};

	// Topic chips: All, then up to five of the profile's top topics (the strip has to fit the screen).
	// A topic replaces the shelves with one row ranked by that topic.
	const TV_CHIPS = 5;
	let chips = $state<string[]>([]);
	let topic = $state<string | undefined>();
	let topicSources: HomeSources['recommendations'] = [];
	const tabs = $derived([
		{ id: 'all', label: $_('newUi.chips.all') },
		...chips.map((chip) => ({ id: chip, label: chipLabel(chip) }))
	]);

	async function refocusChip() {
		await tick();
		body?.querySelector<HTMLElement>('.tv-tab-on')?.focus();
	}

	async function pickTopic(id: string) {
		const next = id === 'all' ? undefined : id;
		if (next === topic) return;
		topic = next;
		topicSources = [];
		setEngineRows();
		void refocusChip();
		if (!next) return;
		const found = await loadTopicSources(next, [
			...(sources?.history ?? []),
			...feedList
		] as KnownVideo[]);
		if (topic !== next) return;
		topicSources = found;
		setEngineRows();
		void refocusChip();
	}

	function tvItem(raw: unknown, progressSeconds = 0): TvItem | undefined {
		const item = toItem(raw, Date.now(), progressSeconds);
		return item ? { ...item, home: true } : undefined;
	}

	// The Shorts shelf, once it has loaded: the engine says where it goes among the rows.
	let shortsRow: Row | undefined;

	function engineRows(): Row[] {
		const profile = get(feedProfileStore);
		chips = steadyChips(chips, topicChips(profile, Date.now(), TV_CHIPS));
		if (topic && !chips.includes(topic)) topic = undefined;
		const result = buildHome(feedList as never[], sources, profile, {
			now: Date.now(),
			topic,
			extra: topic ? topicSources : undefined,
			subscribed: subscribedIds
		});
		const progress: Record<string, number> = {};
		for (const entry of sources?.history ?? []) progress[entry.videoId] = entry.progress;
		reasons = {};
		const cards = (
			items: { videoId: string; reason: string }[],
			limit = TV_ROW_LIMIT
		): TvItem[] => {
			const out: TvItem[] = [];
			for (const item of items) {
				const raw = result.raw.get(item.videoId);
				if (!raw || isItemFiltered(raw as never)) continue;
				const card = tvItem(raw, progress[item.videoId] ?? 0);
				if (!card) continue;
				const reason = item.reason.startsWith('because:')
					? `because:${result.titles[item.reason.slice(8)] ?? ''}`
					: item.reason;
				reasons[item.videoId] = reason;
				out.push({ ...card, reason });
				if (out.length >= limit) break;
			}
			return out;
		};
		const list: Row[] = [];
		// The engine orders the page: For you leads (it carries the hero), then Shorts, Continue, the shelves.
		for (const row of tvRows(result.sections, { shorts: !topic && !!shortsRow })) {
			if (row.kind === 'shorts') {
				if (shortsRow) list.push(shortsRow);
			} else if (row.kind === 'forYou')
				list.push({ id: 'subs', title: $_('tv.forYou'), items: cards(row.items) });
			else if (row.kind === 'continue')
				list.push({ id: 'continue', title: $_('tv.continueWatching'), items: cards(row.items) });
			else if (row.kind === 'because')
				list.push({
					id: `because-${row.seed.videoId}`,
					title: $_('newUi.home.because', { title: row.seed.title }),
					items: cards(row.items)
				});
			else if (row.kind === 'digest')
				list.push({
					id: `digest-${row.channelId}`,
					title: $_('newUi.home.digest', { name: result.channelNames[row.channelId] ?? '' }),
					items: cards(row.items)
				});
			else if (row.kind === 'topic')
				list.push({ id: 'topic', title: chipLabel(topic ?? ''), items: cards(row.items) });
			else list.push({ id: 'explore', title: $_('newUi.home.explore'), items: cards(row.items) });
		}
		return list.filter((row) => row.items.length > 0);
	}

	// The card with focus, as row id and item id, so a re-rank can put focus back where it was.
	function focusedCard(): { row: string; item: string; index: number } | undefined {
		const card = document.activeElement?.closest('.tv-card');
		const cell = card?.closest('.tv-row-cell') as HTMLElement | null;
		const rowElement = card?.closest('.tv-row') as HTMLElement | null;
		if (!cell || !rowElement || !body?.contains(rowElement)) return undefined;
		const row = rows[Number(rowElement.dataset.row)];
		const index = Number(cell.dataset.index);
		return row?.items[index] ? { row: row.id, item: row.items[index].id, index } : undefined;
	}

	async function restoreFocus(was: {
		row: string;
		item: string;
		index: number;
		rowIndex?: number;
	}) {
		await tick();
		const held = document.activeElement as HTMLElement | null;
		if (held?.closest('.tv-card')?.isConnected) {
			// The card may have moved within its row: focusing it again has the row follow it.
			held.blur();
			held.focus({ preventScroll: true });
			return;
		}
		const found = rows.findIndex((row) => row.id === was.row);
		// A row that is gone gives its place to the one that moved up.
		const at = found >= 0 ? found : Math.min(was.rowIndex ?? 0, rows.length - 1);
		const row = rows[at];
		if (!row) return;
		const same = row.items.findIndex((item) => item.id === was.item);
		const index = same >= 0 ? same : Math.min(was.index, row.items.length - 1);
		const target = document.querySelector<HTMLElement>(
			`.tv-row[data-row="${at}"] .tv-row-cell[data-index="${index}"] .tv-card`
		);
		target?.focus();
	}

	// Rebuilds the engine's rows in place; the Shorts row stays where it is.
	function setEngineRows() {
		const was = focusedCard();
		rebuildEngineRows();
		// Until a key has moved focus, it is the screen's own first pick: a re-rank hands it to the
		// new first card instead of following the old one down the row.
		if (was && !moved) void tick().then(focusFirstCard);
		else if (was) void restoreFocus(was);
	}

	let moved = false;

	function focusFirstCard() {
		body?.querySelector<HTMLElement>('.tv-row .tv-card')?.focus({ preventScroll: true });
	}

	function rebuildEngineRows() {
		const fresh = engineRows();
		// The engine's own rows replace the Trending an empty account started with.
		if (fresh.length || topic) rows = fresh;
		if (!hero && rows[0]?.items[0]) hero = rows[0].items[0];
	}

	let subscribedIds: string[] = [];

	async function loadSourcesLater() {
		try {
			subscribedIds = await loadSubscribedIds();
			sources = await loadSources(get(feedProfileStore));
			if (rows.length) setEngineRows();
		} catch {
			// The page is complete without them.
		}
	}

	// A hide or a priority change re-ranks at once; the card the viewer was on is gone and focus moves on.
	const prefsKey = $derived(JSON.stringify($feedProfileStore.prefs));
	$effect(() => {
		void prefsKey;
		untrack(() => {
			if (!feedList.length) return;
			const was = lastCard;
			const lost =
				document.activeElement === document.body ||
				!!document.activeElement?.closest('.tv-cardmenu');
			setEngineRows();
			if (was && lost && onTop()) void restoreFocus(was);
		});
	});

	function hiddenFromHome(entry: unknown): boolean {
		const loose = entry as { videoId?: string; authorId?: string };
		const profile = get(feedProfileStore);
		return (
			(!!loose.videoId && isHidden(profile, 'hiddenVideos', loose.videoId)) ||
			(!!loose.authorId && isHidden(profile, 'hiddenChannels', loose.authorId))
		);
	}

	function unique(list: FeedItems): TvItem[] {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local lookup, not state
		const seen = new Set<string>();
		const result: TvItem[] = [];
		for (const entry of list) {
			const id = extractUniqueId(entry);
			if (seen.has(id) || isItemFiltered(entry)) continue;
			if (hiddenFromHome(entry)) continue;
			seen.add(id);
			const item = toItem(entry);
			if (item) result.push(item);
		}
		return result;
	}

	async function trendingRow(): Promise<Row> {
		const items = unique(await getTrending().catch(() => [])).map((entry) => ({
			...entry,
			home: true
		}));
		return { id: 'trending', title: $_('tv.trending'), items };
	}

	async function load() {
		status = 'loading';
		try {
			const next: Row[] = [];
			if (guest) {
				next.push({ id: 'trending', title: $_('tv.trending'), items: unique(await getTrending()) });
			} else {
				await syncProfile();
				const feed = await getFeed(100, 1);
				feedList = [...feed.notifications, ...feed.videos];
				next.push(...engineRows());
				// Trending is for an account with nothing of its own to show yet.
				if (next.length === 0) next.push(await trendingRow());
			}
			rows = next.filter((row) => row.items.length > 0);
			hero = rows[0]?.items[0];
			status = rows.length ? 'ready' : 'empty';
			loadedAt = Date.now();
		} catch {
			status = 'error';
		}
	}

	// A Shorts shelf: the latest clips of the first few subscriptions, one from each in turn.
	async function loadShorts() {
		if (guest || $interfaceHideShorts) return;
		try {
			const channels = (await getSubscriptions()).slice(0, SHORTS_CHANNELS);
			const lists = await Promise.all(
				channels.map((channel) =>
					getChannelContent(channel.authorId, { type: 'shorts' })
						.then((content) => (content as { videos?: FeedItems }).videos ?? [])
						.then((videos) => videos.filter((entry) => !isItemFiltered(entry)))
						.catch(() => [] as FeedItems)
				)
			);
			const items: TvItem[] = [];
			for (const entry of interleaveShorts(lists as never[][])) {
				const item = toItem(entry);
				// A narrow card has room for the channel alone.
				if (item)
					items.push({
						...item,
						short: true,
						parts: item.parts && { ...item.parts, views: '', age: '' }
					});
			}
			if (items.length === 0) return;
			shortsRow = { id: 'shorts', title: $_('tv.shorts'), items };
			setEngineRows();
		} catch {
			// The page is complete without the shelf.
		}
	}

	// ---- coming back to the app

	// When the rows on screen were read. A feed this old is read again when the app is reopened
	// from the background, or the viewer returns to Home from a video.
	let loadedAt = 0;
	let refreshing = false;
	let stopFeedWatch: (() => void) | undefined;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;

	// Read through a function: `load()` changes the status behind the narrowing of the caller.
	const isReady = () => status === 'ready';

	function onTop(): boolean {
		return !!body?.closest('.tv-screen-top');
	}

	/** Whether focus is on this page (or nowhere), not in the rail or a menu the viewer opened. */
	function focusHere(): boolean {
		const active = document.activeElement;
		return !active || active === document.body || !!body?.contains(active);
	}

	async function refreshWhenStale(attempt = 0, returning = false) {
		if (refreshing || status === 'loading' || !isStale(loadedAt, Date.now())) return;
		// A video on top keeps the thread to itself; Home is read again when the viewer is back.
		if (currentScreen()?.kind === 'watch') return;
		refreshing = true;
		const started = Date.now();
		try {
			if (status !== 'ready') {
				await load();
				if (isReady()) void Promise.all([loadShorts(), loadSourcesLater()]);
			} else {
				await quietRefresh(true, returning);
			}
			reportResume(`home refreshed in ${Date.now() - started}ms status=${status}`);
		} catch {
			// A set waking from standby may have no network yet: the rows on screen stay, and one
			// more try follows shortly.
			reportResume(`home refresh failed, attempt ${attempt + 1}`);
			if (attempt < 3)
				retryTimer = setTimeout(() => void refreshWhenStale(attempt + 1, returning), 8000);
		} finally {
			refreshing = false;
		}
	}

	/**
	 * Reads the feed again and swaps the rows in place. A viewer deep in a row keeps the card they
	 * were on; one at the top, or one whose front rows are mostly new, starts over from the top.
	 * `returning` from a video opened here, they keep their place whatever is new.
	 */
	async function quietRefresh(watchFeed: boolean, returning = false) {
		const was = focusedCard();
		const wasRow = was ? rows.findIndex((row) => row.id === was.row) : -1;
		const front = () =>
			(rows.find((row) => row.id === 'subs') ?? rows[0])?.items.map((i) => i.id) ?? [];
		const before = front();
		const previous = { rows, feedList };
		forgetSources();
		if (guest) {
			const items = unique(await getTrending());
			if (items.length === 0) throw new Error('no trending');
			rows = [{ id: 'trending', title: $_('tv.trending'), items }];
		} else {
			await syncProfile();
			const feed = await getFeed(100, 1);
			feedList = [...feed.notifications, ...feed.videos];
			rebuildEngineRows();
		}
		const after = front();
		if (before.length > 0 && after.length === 0) {
			// An answer with nothing in it is no news: the viewer keeps what was on screen.
			({ rows, feedList } = previous);
			throw new Error('empty feed');
		}
		loadedAt = Date.now();
		const changed = changedShare(before, after);
		const placement =
			returning && was
				? 'keep'
				: refreshPlacement(was ? { row: wasRow, index: was.index } : undefined, changed);
		reportResume(`home placement ${placement} changed=${changed.toFixed(2)}`);
		await tick();
		if (placement === 'top') {
			hero = rows[0]?.items[0];
			scrolled = false;
			if (body) setOffset(body, 'y', 0);
			if (onTop() && focusHere()) focusFirstCard();
		} else if (was && onTop()) {
			await restoreFocus(was);
		}
		if (!guest) void Promise.all([loadShorts(), loadSourcesLater()]);
		if (watchFeed && !guest) {
			// YouTube.js reads the channels one after another; what they bring lands as the feed updates.
			stopFeedWatch?.();
			stopFeedWatch = afterFeedUpdate(() => void quietRefresh(false, returning).catch(() => {}));
		}
	}

	// Back from down the page goes to its top first; from there it asks to leave.
	function backToTop(): boolean {
		if (!scrolled || !onTop() || !focusHere()) return false;
		focusFirstCard();
		return true;
	}

	onMount(() => {
		const releaseBack = registerBack(backToTop);
		void load().then(() => Promise.all([loadShorts(), loadSourcesLater()]));
		const stopResume = watchResume(() => void refreshWhenStale());
		return () => {
			releaseBack();
			stopResume();
			stopFeedWatch?.();
			clearTimeout(retryTimer);
			clearTimeout(heroTimer);
			clearTimeout(shownTimer);
		};
	});

	// Back on Home from a video that played for a while: the feed may be old by then.
	$effect(() => {
		const entry = $stack[$stack.length - 1];
		if (entry?.kind !== 'home') return;
		// Focus goes back to the card first: the refresh reads the viewer's place from it.
		const timer = setTimeout(() => void refreshWhenStale(0, true), 100);
		return () => clearTimeout(timer);
	});

	// The last card that had focus: a re-rank asked from its menu starts from the menu row.
	let lastCard: { row: string; item: string; index: number; rowIndex: number } | undefined;

	// Where the focused row's heading sits once focus is below the first row: the
	// first row keeps the hero above it, every other row is held at this height.
	const ANCHOR = 90;

	// The hero follows focus, but only once focus has rested: repainting a
	// full-screen picture at key-repeat speed is more than the TV's engine does.
	function follow(item: TvItem, rowIndex: number, heroFollows = true) {
		clearTimeout(heroTimer);
		if (heroFollows) heroTimer = setTimeout(() => (hero = item), 400);
		// A card that held focus and was moved on from has been offered.
		clearTimeout(shownTimer);
		if (item.home) shownTimer = setTimeout(() => noteShown(item.id, item.channelId ?? ''), 1500);
		if (!body) return;
		const heading = body.querySelectorAll<HTMLElement>('.tv-row-title')[rowIndex];
		const offset = rowIndex === 0 || !heading ? 0 : Math.max(0, heading.offsetTop - ANCHOR);
		setOffset(body, 'y', offset);
		scrolled = offset > 0;
	}

	function onfocusin(event: FocusEvent) {
		const target = event.target as HTMLElement;
		if (target.closest('.tv-tabs') && body) {
			setOffset(body, 'y', 0);
			scrolled = false;
			return;
		}
		const card = target.closest('.tv-card') as HTMLElement | null;
		if (!card) return;
		const rowElement = card.closest('.tv-row') as HTMLElement | null;
		if (!rowElement) return;
		const rowIndex = Number(rowElement.dataset.row);
		const itemIndex = Number((card.closest('.tv-row-cell') as HTMLElement | null)?.dataset.index);
		const item = rows[rowIndex]?.items[itemIndex];
		// A vertical clip is no backdrop: the hero keeps the last video it showed.
		if (!item) return;
		lastCard = { row: rows[rowIndex].id, item: item.id, index: itemIndex, rowIndex };
		follow(item, rowIndex, !item.short);
	}
</script>

<div
	class="tv-home"
	class:tv-home-scrolled={scrolled}
	{onfocusin}
	onkeydown={() => (moved = true)}
	role="presentation"
>
	{#if status === 'ready'}
		<div class="tv-home-body" bind:this={body}>
			<div class="tv-hero" class:tv-hero-with-chips={chips.length > 0}>
				{#if hero?.thumb}<Thumb src={hero.thumb} className="tv-hero-art" />{/if}
				<div class="tv-hero-shade"></div>
				{#if hero}
					<div class="tv-hero-text">
						<div class="tv-hero-title">{hero.title}</div>
						<div class="tv-hero-channel">
							<Avatar label={hero.channel} size={48} />
							<span>{hero.channel}</span>
						</div>
						<div class="tv-hero-meta">
							{[hero.stats, hero.duration].filter(Boolean).join(' · ')}
						</div>
					</div>
				{/if}
				{#if chips.length}
					<div class="tv-hero-chips">
						<Tabs {tabs} active={topic ?? 'all'} onpick={pickTopic} />
					</div>
				{/if}
			</div>
			{#each rows as row, rowIndex (row.id)}
				<div class="tv-row-title">{row.title}</div>
				<div
					class="tv-row"
					class:tv-row-shorts={row.id === 'shorts'}
					data-row={rowIndex}
					data-shorts-row={row.id === 'shorts' ? '' : undefined}
				>
					<div class="tv-row-track">
						{#each row.items as item, index (item.id)}
							<div class="tv-row-cell" data-index={index}>
								<Card {item} onselect={(entry) => openItem(entry, null, row.items)} />
							</div>
						{/each}
					</div>
				</div>
			{/each}
			<div class="tv-row-end"></div>
		</div>
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={load} skeleton="home" />
	{/if}
</div>
