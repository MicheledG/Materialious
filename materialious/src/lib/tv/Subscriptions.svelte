<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { getFeed, getSubscriptions } from '#lib/api/index';
	import { isItemFiltered } from '#lib/filtering/index';
	import { extractUniqueId } from '#lib/feed';
	import { avatarFromChannelId } from '#lib/thumbnail';
	import Avatar from './Avatar.svelte';
	import Grid from './Grid.svelte';
	import Icon from './Icon.svelte';
	import Status from './Status.svelte';
	import Thumb from './Thumb.svelte';
	import { toItem, type TvItem } from './items';
	import { openItem } from './open';
	import { cardItems, currentScreen, push, stack, subscriptionChange, unsubscribed } from './nav';
	import { setOffset } from './scroll';
	import { afterFeedUpdate } from './feedWatch';
	import { changedShare, isStale, refreshPlacement, reportResume, watchResume } from './resume';
	import { feedProfileStore } from '#lib/feed/profileStore';
	import { subscriptionsOrder } from '#lib/stores/interface';
	import { orderSubscribed } from '#lib/newui/subscriptionChannels';
	import { channelLatest, rememberLatest, uploadsSeen } from '#lib/newui/uploadsSeen';

	type Chip = { id: string; name: string; thumb: string };

	let base = $state<Chip[]>([]);
	const chips = $derived(
		orderSubscribed(
			base.map((chip) => ({ author: chip.name, authorId: chip.id, chip })),
			$subscriptionsOrder,
			$feedProfileStore,
			$channelLatest,
			$uploadsSeen,
			Date.now()
		).map((line) => line.chip)
	);
	let videos = $state<TvItem[]>([]);

	async function read() {
		const [channels, feed] = await Promise.all([getSubscriptions(), getFeed(100, 1)]);
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local lookup, not state
		const seen = new Set<string>();
		const list: TvItem[] = [];
		for (const entry of [...feed.notifications, ...feed.videos]) {
			const id = extractUniqueId(entry);
			if (seen.has(id) || isItemFiltered(entry)) continue;
			seen.add(id);
			const item = toItem(entry);
			if (item) list.push(item);
		}
		rememberLatest([...feed.notifications, ...feed.videos] as never[]);
		const chipList = await Promise.all(
			channels.map(async (channel) => ({
				id: channel.authorId,
				name: channel.author,
				thumb: ((await avatarFromChannelId(channel.authorId).catch(() => '')) || '') as string
			}))
		);
		return { list, chipList };
	}

	async function load() {
		status = 'loading';
		try {
			const { list, chipList } = await read();
			videos = list;
			base = chipList;
			status = base.length || videos.length ? 'ready' : 'empty';
			loadedAt = Date.now();
		} catch {
			status = 'error';
		}
	}

	// ---- coming back to the app

	// When the lists on screen were read: a feed this old is read again when the app is reopened
	// from the background, or the viewer returns here from a video.
	let loadedAt = 0;
	let refreshing = false;
	let page: HTMLElement | undefined = $state();
	let stopFeedWatch: (() => void) | undefined;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;

	// A new order moves the chips' elements, and the engine drops focus from one that moves: it is
	// put back on the same chip.
	$effect.pre(() => {
		void chips;
		const held = document.activeElement as HTMLElement | null;
		if (!held?.classList.contains('tv-chip') || !page?.contains(held)) return;
		void tick().then(() => {
			if (document.activeElement !== document.body) return;
			const target = held.isConnected ? held : page?.querySelector<HTMLElement>('.tv-chip');
			target?.focus({ preventScroll: true });
		});
	});
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');

	async function refreshWhenStale(attempt = 0, returning = false) {
		if (refreshing || status === 'loading' || !isStale(loadedAt, Date.now())) return;
		if (currentScreen()?.kind === 'watch') return;
		refreshing = true;
		const started = Date.now();
		try {
			if (status !== 'ready') await load();
			else await quietRefresh(true, returning);
			reportResume(`subscriptions refreshed in ${Date.now() - started}ms status=${status}`);
		} catch {
			reportResume(`subscriptions refresh failed, attempt ${attempt + 1}`);
			if (attempt < 3)
				retryTimer = setTimeout(() => void refreshWhenStale(attempt + 1, returning), 8000);
		} finally {
			refreshing = false;
		}
	}

	/** The grid card with focus, and where it stands in the list. */
	function focusedVideo(): { id: string; index: number } | undefined {
		const card = document.activeElement?.closest('.tv-card');
		if (!card || !page?.contains(card) || !card.closest('.tv-grid')) return undefined;
		const id = cardItems.get(card)?.id;
		const index = videos.findIndex((item) => item.id === id);
		return id && index >= 0 ? { id, index } : undefined;
	}

	function gridCards(): HTMLElement[] {
		return Array.from(page?.querySelectorAll<HTMLElement>('.tv-grid .tv-card') ?? []);
	}

	async function quietRefresh(watchFeed: boolean, returning = false) {
		const was = focusedVideo();
		const before = videos.slice(0, 12).map((item) => item.id);
		const { list, chipList } = await read();
		if (list.length === 0 && videos.length > 0) throw new Error('empty feed');
		videos = list;
		base = chipList;
		loadedAt = Date.now();
		const changed = changedShare(
			before,
			list.slice(0, 12).map((item) => item.id)
		);
		// The grid has four cards a row: from the third row on, the viewer has gone somewhere.
		// Back from a video opened here, the viewer keeps their place whatever is new.
		const placement =
			returning && was
				? 'keep'
				: refreshPlacement(was ? { row: was.index >= 8 ? 1 : 0, index: 0 } : undefined, changed);
		reportResume(`subscriptions placement ${placement} changed=${changed.toFixed(2)}`);
		await tick();
		const onTop = !!page?.closest('.tv-screen-top');
		if (placement === 'top') {
			const body = page?.querySelector<HTMLElement>('.tv-vbody');
			if (body) setOffset(body, 'y', 0);
			if (was && onTop) gridCards()[0]?.focus({ preventScroll: true });
		} else if (was && onTop) {
			const cards = gridCards();
			const held = document.activeElement as HTMLElement | null;
			const target =
				held && held.isConnected && held.closest('.tv-card')
					? held
					: (cards.find((card) => cardItems.get(card)?.id === was.id) ??
						cards[Math.min(was.index, cards.length - 1)]);
			target?.focus({ preventScroll: true });
		}
		if (watchFeed) {
			stopFeedWatch?.();
			stopFeedWatch = afterFeedUpdate(() => void quietRefresh(false, returning).catch(() => {}));
		}
	}

	onMount(() => {
		void load();
		const stopResume = watchResume(() => void refreshWhenStale());
		return () => {
			stopResume();
			stopFeedWatch?.();
			clearTimeout(retryTimer);
		};
	});

	$effect(() => {
		const entry = $stack[$stack.length - 1];
		if (entry?.kind !== 'subs') return;
		// Focus goes back to the card first: the refresh reads the viewer's place from it.
		const timer = setTimeout(() => void refreshWhenStale(0, true), 100);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		const gone = $unsubscribed;
		if (gone) untrack(() => (base = base.filter((chip) => chip.id !== gone.id)));
	});

	// Subscribed in the player over this screen: the channel and its uploads are read on the way back.
	$effect(() => {
		const change = $subscriptionChange;
		untrack(() => {
			if (change?.subscribed && status === 'ready' && !base.some((chip) => chip.id === change.id))
				loadedAt = 0;
		});
	});
</script>

<div class="tv-page" bind:this={page}>
	<div class="tv-page-title">{$_('newUi.subscriptions')}</div>
	{#if status === 'ready'}
		<div class="tv-row tv-strip">
			<div class="tv-row-track">
				{#each chips as chip (chip.id)}
					<div class="tv-row-cell">
						<button
							class="tv-chip"
							onclick={() => push({ kind: 'channel', id: chip.id, name: chip.name })}
						>
							<span class="tv-chip-art">
								{#if chip.thumb}<Thumb src={chip.thumb} className="tv-chip-img" />
								{:else}<Avatar label={chip.name} size={120} />{/if}
							</span>
							<span class="tv-chip-name">{chip.name}</span>
						</button>
					</div>
				{/each}
				<div class="tv-row-cell">
					<button class="tv-chip" onclick={() => push({ kind: 'channels' })}>
						<span class="tv-chip-art tv-chip-all"><Icon name="channels" size={56} /></span>
						<span class="tv-chip-name">{$_('tv.allChannels')}</span>
					</button>
				</div>
			</div>
		</div>
		{#if videos.length}
			<Grid items={videos} columns={4} onselect={(item) => openItem(item, null, videos)} />
		{:else}
			<Status state="empty" empty={$_('tv.nothingYet')} />
		{/if}
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={load} skeleton="strip" />
	{/if}
</div>
