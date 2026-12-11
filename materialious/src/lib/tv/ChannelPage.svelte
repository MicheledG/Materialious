<script lang="ts">
	import { onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import {
		amSubscribed,
		deleteUnsubscribe,
		getChannel,
		getChannelContent,
		postSubscribe
	} from '#lib/api/index';
	import type { ChannelContentVideos, ChannelPage } from '#lib/api/model';
	import { isItemFiltered } from '#lib/filtering/index';
	import { extractUniqueId } from '#lib/feed';
	import { invidiousAuthStore, rawMasterKeyStore } from '#lib/store';
	import Avatar from './Avatar.svelte';
	import Grid from './Grid.svelte';
	import Status from './Status.svelte';
	import Thumb from './Thumb.svelte';
	import { compactCount, pickThumbnail, toItem, type TvItem } from './items';
	import { openItem } from './open';
	import { showToast } from './nav';

	let { id, name = '' }: { id: string; name?: string } = $props();

	let info = $state<ChannelPage | undefined>();
	let items = $state<TvItem[]>([]);
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');
	let subscribed = $state<boolean | undefined>();
	let more: (() => Promise<ChannelContentVideos>) | undefined;
	let loadingMore = false;

	const signedIn = $derived(!!$rawMasterKeyStore || !!$invidiousAuthStore);

	function add(list: ChannelContentVideos['videos']) {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local lookup, not state
		const seen = new Set(items.map((item) => item.id));
		const fresh: TvItem[] = [];
		for (const video of list) {
			if (isItemFiltered(video) || seen.has(extractUniqueId(video))) continue;
			const item = toItem(video);
			if (item) {
				seen.add(item.id);
				fresh.push(item);
			}
		}
		items = [...items, ...fresh];
	}

	async function load() {
		status = 'loading';
		try {
			const [channel, content] = await Promise.all([
				getChannel(id),
				getChannelContent(id, { type: 'videos' })
			]);
			info = channel;
			const videos = content as ChannelContentVideos;
			items = [];
			add(videos.videos ?? []);
			more = videos.getContinuation;
			status = items.length ? 'ready' : 'empty';
			if (signedIn) subscribed = await amSubscribed(id).catch(() => undefined);
		} catch {
			status = 'error';
		}
	}

	async function loadMore() {
		if (!more || loadingMore) return;
		loadingMore = true;
		try {
			const next = await more();
			add(next.videos ?? []);
			more = next.getContinuation;
		} catch {
			more = undefined;
		} finally {
			loadingMore = false;
		}
	}

	async function toggle() {
		try {
			if (subscribed) await deleteUnsubscribe(id);
			else await postSubscribe(id, info?.author ?? name);
			subscribed = !subscribed;
		} catch {
			showToast($_('tv.loadFailed'));
		}
	}

	onMount(() => void load());
</script>

<div class="tv-page">
	<div class="tv-channel-head">
		{#if info}
			{@const avatar = pickThumbnail(info.authorThumbnails, 160)}
			{#if avatar}<span class="tv-channel-avatar"><Thumb src={avatar} className="tv-channel-avatar-img" /></span>
			{:else}<Avatar label={info.author} size={120} />{/if}
		{/if}
		<div class="tv-channel-text">
			<div class="tv-page-title tv-page-title-tight">{info?.author ?? name}</div>
			{#if info?.subCount}<div class="tv-muted tv-channel-subs">{compactCount(info.subCount)}</div>{/if}
		</div>
		{#if signedIn && subscribed !== undefined}
			<button class="tv-button" onclick={toggle}>
				{subscribed ? $_('tv.subscribed') : $_('tv.subscribe')}
			</button>
		{/if}
	</div>
	{#if status === 'ready'}
		<Grid {items} onselect={(item) => openItem(item)} onmore={loadMore} />
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={load} />
	{/if}
</div>
