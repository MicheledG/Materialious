<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { getSubscriptions } from '#lib/api/index';
	import { avatarFromChannelId } from '#lib/thumbnail';
	import Grid from './Grid.svelte';
	import Status from './Status.svelte';
	import type { TvItem } from './items';
	import { openItem } from './open';
	import { unsubscribed } from './nav';

	let items = $state<TvItem[]>([]);
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');

	async function load() {
		status = 'loading';
		try {
			const channels = await getSubscriptions();
			const sorted = [...channels].sort((a, b) =>
				a.author.localeCompare(b.author, undefined, { sensitivity: 'base' })
			);
			items = await Promise.all(
				sorted.map(async (channel) => ({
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
			status = items.length ? 'ready' : 'empty';
		} catch {
			status = 'error';
		}
	}

	onMount(() => void load());

	// A channel unsubscribed from in the actions menu leaves the grid.
	$effect(() => {
		const gone = $unsubscribed;
		if (gone) untrack(() => (items = items.filter((entry) => entry.id !== gone.id)));
	});
</script>

<div class="tv-page">
	<div class="tv-page-title">{$_('tv.allChannels')}</div>
	{#if status === 'ready'}
		<Grid {items} columns={6} onselect={(item) => openItem(item)} />
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={load} />
	{/if}
</div>
