<script lang="ts">
	import { onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { isItemFiltered } from '#lib/filtering/index';
	import { loadEntirePlaylist } from '#lib/playlist';
	import Grid from './Grid.svelte';
	import Status from './Status.svelte';
	import { toItem, type TvItem } from './items';
	import { openVideo } from './nav';

	let { id, title = '' }: { id: string; title?: string } = $props();

	let items = $state<TvItem[]>([]);
	let name = $state('');
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');

	async function load() {
		status = 'loading';
		try {
			const playlist = await loadEntirePlaylist(id);
			name = playlist.info?.title ?? title;
			items = playlist.videos
				.filter((video) => !isItemFiltered(video))
				.map((video) => toItem(video))
				.filter((entry): entry is TvItem => !!entry);
			status = items.length ? 'ready' : 'empty';
		} catch {
			status = 'error';
		}
	}

	onMount(() => void load());
</script>

<div class="tv-page">
	<div class="tv-page-title">{name || title}</div>
	{#if status === 'ready'}
		<div class="tv-actions tv-actions-top">
			<button class="tv-button" onclick={() => openVideo(items[0].id, id)}>{$_('tv.playAll')}</button>
		</div>
		<Grid {items} onselect={(item) => openVideo(item.id, id)} />
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={load} />
	{/if}
</div>
