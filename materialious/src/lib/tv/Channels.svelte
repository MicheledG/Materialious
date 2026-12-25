<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { getSubscriptions } from '#lib/api/index';
	import { avatarFromChannelId } from '#lib/thumbnail';
	import Grid from './Grid.svelte';
	import Status from './Status.svelte';
	import type { TvItem } from './items';
	import { openItem } from './open';
	import Tabs from './Tabs.svelte';
	import { subscriptionChange, unsubscribed } from './nav';
	import { feedProfileStore } from '#lib/feed/profileStore';
	import { subscriptionsOrder } from '#lib/stores/interface';
	import {
		channelOrders,
		orderSubscribed,
		type ChannelOrder
	} from '#lib/newui/subscriptionChannels';
	import { channelLatest, uploadsSeen } from '#lib/newui/uploadsSeen';

	let base = $state<TvItem[]>([]);
	const items = $derived(
		orderSubscribed(
			base.map((entry) => ({ author: entry.title, authorId: entry.id, entry })),
			$subscriptionsOrder,
			$feedProfileStore,
			$channelLatest,
			$uploadsSeen,
			Date.now()
		).map((line) => line.entry)
	);
	const labels: Record<ChannelOrder, string> = $derived({
		relevant: $_('newUi.subs.sortRelevant'),
		new: $_('newUi.subs.sortRecent'),
		name: $_('newUi.subs.sortName')
	});
	const tabs = $derived(channelOrders.map((id) => ({ id, label: labels[id] })));
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');

	async function load(quiet = false) {
		if (!quiet) status = 'loading';
		try {
			const channels = await getSubscriptions();
			base = await Promise.all(
				channels.map(async (channel) => ({
					kind: 'channel' as const,
					id: channel.authorId,
					title: channel.author,
					meta: '',
					stats: '',
					thumb: ((await avatarFromChannelId(channel.authorId).catch(() => '')) || '') as string,
					duration: '',
					live: false,
					progress: 0,
					subscribed: true,
					channelId: channel.authorId,
					channel: channel.author
				}))
			);
			status = base.length ? 'ready' : 'empty';
		} catch {
			if (!quiet) status = 'error';
		}
	}

	onMount(() => void load());

	// Subscribed in the player over this screen: the channel comes back to the grid.
	$effect(() => {
		const change = $subscriptionChange;
		untrack(() => {
			if (change?.subscribed && status !== 'loading' && !base.some((e) => e.id === change.id))
				void load(true);
		});
	});

	// A channel unsubscribed from in the actions menu leaves the grid.
	$effect(() => {
		const gone = $unsubscribed;
		if (!gone) return;
		untrack(() => {
			const at = items.findIndex((entry) => entry.id === gone.id);
			base = base.filter((entry) => entry.id !== gone.id);
			// The sort tabs come before the grid, so focus would fall on them: stay on the grid.
			void tick().then(() => {
				const cards = document.querySelectorAll<HTMLElement>('.tv-screen-top .tv-card');
				cards[Math.min(Math.max(at, 0), cards.length - 1)]?.focus({ preventScroll: true });
			});
		});
	});
</script>

<div class="tv-page">
	<div class="tv-page-title">{$_('tv.allChannels')}</div>
	{#if status === 'ready'}
		<Tabs
			{tabs}
			active={$subscriptionsOrder}
			onpick={(id) => subscriptionsOrder.set(id as ChannelOrder)}
		/>
		<Grid {items} columns={6} onselect={(item) => openItem(item)} />
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={() => load()} />
	{/if}
</div>
