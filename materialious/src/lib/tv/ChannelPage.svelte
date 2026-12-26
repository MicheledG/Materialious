<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import {
		amSubscribed,
		deleteUnsubscribe,
		getChannel,
		getChannelContent,
		postSubscribe
	} from '#lib/api/index';
	import type {
		ChannelContentPlaylists,
		ChannelContentTypes,
		ChannelContentVideos,
		ChannelPage
	} from '#lib/api/model';
	import { isItemFiltered } from '#lib/filtering/index';
	import { priorityOf } from '#lib/feed/engine/profile';
	import { prioritise } from '#lib/feed/feedActions';
	import { feedProfileStore } from '#lib/feed/profileStore';
	import { extractUniqueId } from '#lib/feed';
	import { invidiousAuthStore, rawMasterKeyStore } from '#lib/store';
	import Avatar from './Avatar.svelte';
	import Card from './Card.svelte';
	import Confirm from './Confirm.svelte';
	import Grid from './Grid.svelte';
	import Status from './Status.svelte';
	import Tabs from './Tabs.svelte';
	import Thumb from './Thumb.svelte';
	import { compactCount, pickThumbnail, toItem, type TvItem } from './items';
	import { openItem } from './open';
	import { localeFormat } from './format';
	import { registerBack, showToast, subscriptionChange, unsubscribed } from './nav';

	let { id, name = '' }: { id: string; name?: string } = $props();

	type TabId = 'home' | 'videos' | 'shorts' | 'live' | 'playlists';
	type ShelfId = Exclude<TabId, 'home'>;
	type TabState = {
		items: TvItem[];
		status: 'loading' | 'ready' | 'error' | 'empty';
		more?: () => Promise<ChannelContentVideos>;
	};
	const TYPE: Record<ShelfId, ChannelContentTypes> = {
		videos: 'videos',
		shorts: 'shorts',
		live: 'streams',
		playlists: 'playlists'
	};

	let info = $state<ChannelPage | undefined>();
	let infoStatus = $state<'loading' | 'ready' | 'error'>('loading');
	let tab = $state<TabId>('home');
	let tabs = $state<Record<ShelfId, TabState>>({
		videos: { items: [], status: 'loading' },
		shorts: { items: [], status: 'loading' },
		live: { items: [], status: 'loading' },
		playlists: { items: [], status: 'loading' }
	});
	let subscribed = $state<boolean | undefined>();
	let loadingMore = false;
	const loaded: Partial<Record<ShelfId, boolean>> = {};

	const signedIn = $derived(!!$rawMasterKeyStore || !!$invidiousAuthStore);
	const labels = $derived<{ id: TabId; label: string }[]>([
		{ id: 'home', label: $_('tv.home') },
		{ id: 'videos', label: $_('tv.videos') },
		{ id: 'shorts', label: $_('tv.shorts') },
		{ id: 'live', label: $_('tv.live') },
		{ id: 'playlists', label: $_('newUi.playlists') }
	]);
	const current = $derived(tab === 'home' ? undefined : tabs[tab]);
	const SHELVES: ShelfId[] = ['videos', 'shorts', 'live', 'playlists'];
	const shelves = $derived(SHELVES.filter((id) => tabs[id].status === 'ready'));
	const homeStatus = $derived<'loading' | 'ready' | 'empty'>(
		shelves.length > 0
			? 'ready'
			: SHELVES.some((id) => tabs[id].status === 'loading')
				? 'loading'
				: 'empty'
	);

	function convert(
		list: ChannelContentVideos['videos'],
		which: ShelfId,
		known: TvItem[]
	): TvItem[] {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local lookup, not state
		const seen = new Set(known.map((item) => item.id));
		const fresh: TvItem[] = [];
		for (const video of list) {
			if (isItemFiltered(video) || seen.has(extractUniqueId(video))) continue;
			const item = toItem(video);
			if (!item) continue;
			if (which === 'shorts') item.short = true;
			seen.add(item.id);
			fresh.push(item);
		}
		return fresh;
	}

	async function loadTab(which: ShelfId) {
		if (loaded[which]) return;
		loaded[which] = true;
		tabs[which] = { items: [], status: 'loading' };
		try {
			const content = await getChannelContent(id, { type: TYPE[which] });
			if (which === 'playlists') {
				const items = ((content as ChannelContentPlaylists).playlists ?? [])
					.map((entry) => toItem(entry))
					.filter((entry): entry is TvItem => !!entry);
				tabs[which] = { items, status: items.length ? 'ready' : 'empty' };
				return;
			}
			const videos = content as ChannelContentVideos;
			const items = convert(videos.videos ?? [], which, []);
			tabs[which] = {
				items,
				status: items.length ? 'ready' : 'empty',
				more: videos.getContinuation
			};
		} catch {
			loaded[which] = false;
			tabs[which] = { items: [], status: 'error' };
		}
	}

	async function load() {
		infoStatus = 'loading';
		try {
			info = await getChannel(id);
			infoStatus = 'ready';
			for (const which of SHELVES) void loadTab(which);
			if (signedIn) {
				subscribed = await amSubscribed(id).catch(() => undefined);
				wasSubscribed = !!subscribed;
			}
		} catch {
			infoStatus = 'error';
		}
	}

	async function loadMore() {
		if (tab === 'home') return;
		const which = tab;
		const next = tabs[which].more;
		if (!next || loadingMore) return;
		loadingMore = true;
		try {
			const found = await next();
			tabs[which] = {
				...tabs[which],
				items: [...tabs[which].items, ...convert(found.videos ?? [], which, tabs[which].items)],
				more: found.getContinuation
			};
		} catch {
			// Not the end of the list: the next card reached asks again.
		} finally {
			loadingMore = false;
		}
	}

	function pick(which: string) {
		tab = which as TabId;
		if (tab !== 'home') void loadTab(tab);
	}

	// The bell is the channel's weight in Home (All is More, Personalized Normal, None Less), as on the
	// web and in the native app. One press moves to the next level.
	const BELL = [
		{ value: 'normal', label: 'newUi.bell.personalized' },
		{ value: 'more', label: 'newUi.bell.all' },
		{ value: 'less', label: 'newUi.bell.none' }
	] as const;
	const bellIndex = $derived(
		Math.max(
			0,
			BELL.findIndex((entry) => entry.value === priorityOf($feedProfileStore, id))
		)
	);

	function nextBell() {
		const next = BELL[(bellIndex + 1) % BELL.length];
		prioritise(id, next.value);
		showToast(`${$_('newUi.bell.title')}: ${$_(next.label)}`);
	}

	let wasSubscribed = false;
	let confirming = $state(false);
	let subscribeButton: HTMLElement | undefined = $state();
	let releaseBack: (() => void) | undefined;

	function askUnsubscribe() {
		confirming = true;
		releaseBack = registerBack(() => {
			closeConfirm();
			return true;
		});
	}

	function closeConfirm() {
		releaseBack?.();
		confirming = false;
		void tick().then(() => subscribeButton?.focus({ preventScroll: true }));
	}

	let toggling = false;
	async function toggle() {
		if (toggling) return;
		toggling = true;
		const next = !subscribed;
		try {
			if (next) await postSubscribe(id, info?.author ?? name);
			else {
				await deleteUnsubscribe(id);
				showToast($_('tv.unsubscribedFrom', { name: info?.author ?? name }));
			}
			subscribed = next;
			// Another page of the channel may be open further down.
			subscriptionChange.set({ id, subscribed: next });
		} catch {
			showToast($_('tv.loadFailed'));
		} finally {
			toggling = false;
		}
	}

	$effect(() => {
		const change = $subscriptionChange;
		if (change?.id === id) subscribed = change.subscribed;
	});

	// Told on leaving: the lists below move focus to their grid when they hear of it.
	onDestroy(() => {
		releaseBack?.();
		if (wasSubscribed && subscribed === false) unsubscribed.set({ id, name: info?.author ?? name });
	});

	onMount(() => void load());
</script>

<div class="tv-page">
	<div class="tv-channel-head">
		{#if info}
			{@const avatar = pickThumbnail(info.authorThumbnails, 160)}
			{#if avatar}<span class="tv-channel-avatar"
					><Thumb src={avatar} className="tv-channel-avatar-img" /></span
				>
			{:else}<Avatar label={info.author} size={120} />{/if}
		{/if}
		<div class="tv-channel-text">
			<div class="tv-page-title tv-page-title-tight">{info?.author ?? name}</div>
			{#if info?.subCount}<div class="tv-muted tv-channel-subs">
					{localeFormat.subscribers(compactCount(info.subCount))}
				</div>{/if}
		</div>
		{#if signedIn && subscribed !== undefined}
			<button
				class="tv-button"
				bind:this={subscribeButton}
				onclick={() => (subscribed ? askUnsubscribe() : void toggle())}
			>
				{subscribed ? $_('tv.subscribed') : $_('tv.subscribe')}
			</button>
			{#if subscribed}
				<button class="tv-button" data-bell onclick={nextBell}>
					{$_('newUi.bell.title')}: {$_(BELL[bellIndex].label)}
				</button>
			{/if}
		{/if}
	</div>
	{#if infoStatus === 'ready'}
		<Tabs tabs={labels} active={tab} onpick={pick} />
		{#if tab === 'home'}
			{#if homeStatus === 'ready'}
				<div class="tv-vframe tv-shelf-frame">
					<div class="tv-vbody tv-shelves">
						{#each shelves as shelf (shelf)}
							{@const list = tabs[shelf].items.slice(0, 10)}
							<div class="tv-shelf-title">{labels.find((entry) => entry.id === shelf)?.label}</div>
							<div
								class="tv-row tv-shelf"
								class:tv-shelf-shorts={shelf === 'shorts'}
								data-shelf={shelf}
							>
								<div class="tv-row-track">
									{#each list as item (item.id)}
										<div class="tv-row-cell">
											<Card {item} onselect={(entry) => openItem(entry, null, tabs[shelf].items)} />
										</div>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				</div>
			{:else}
				<Status state={homeStatus} empty={$_('tv.nothingYet')} />
			{/if}
		{:else if current && current.status === 'ready'}
			{#key tab}
				<Grid
					items={current.items}
					columns={tab === 'shorts' ? 5 : 4}
					onselect={(item) => openItem(item, null, current.items)}
					onmore={loadMore}
				/>
			{/key}
		{:else if current}
			<Status
				state={current.status}
				empty={$_('tv.nothingYet')}
				onretry={() => {
					if (tab === 'home') return;
					loaded[tab] = false;
					void loadTab(tab);
				}}
			/>
		{/if}
	{:else}
		<Status state={infoStatus} onretry={load} />
	{/if}
</div>

{#if confirming}
	<Confirm
		title={$_('tv.unsubscribe')}
		note={$_('tv.unsubscribeFrom', { name: info?.author ?? name })}
		action={$_('tv.unsubscribe')}
		onconfirm={() => {
			closeConfirm();
			void toggle();
		}}
		oncancel={closeConfirm}
	/>
{/if}
