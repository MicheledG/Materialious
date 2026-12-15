<script lang="ts">
	import { onMount, untrack } from 'svelte';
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
	import { push, unsubscribed } from './nav';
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
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');

	async function load() {
		status = 'loading';
		try {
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
			videos = list;
			rememberLatest([...feed.notifications, ...feed.videos] as never[]);
			base = await Promise.all(
				channels.map(async (channel) => ({
					id: channel.authorId,
					name: channel.author,
					thumb: ((await avatarFromChannelId(channel.authorId).catch(() => '')) || '') as string
				}))
			);
			status = base.length || videos.length ? 'ready' : 'empty';
		} catch {
			status = 'error';
		}
	}

	onMount(() => void load());

	$effect(() => {
		const gone = $unsubscribed;
		if (gone) untrack(() => (base = base.filter((chip) => chip.id !== gone.id)));
	});
</script>

<div class="tv-page">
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
