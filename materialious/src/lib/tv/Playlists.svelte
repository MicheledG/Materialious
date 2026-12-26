<script lang="ts">
	import { onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { expirePersonalPlaylists, getPersonalPlaylists } from '#lib/api/index';
	import Grid from './Grid.svelte';
	import { onReturnAfterAway } from '#lib/returnAfterAway';
	import Status from './Status.svelte';
	import { toItem, type TvItem } from './items';
	import { openItem } from './open';
	import { keepingFocus } from './scroll';

	let { embedded = false }: { embedded?: boolean } = $props();

	let items = $state<TvItem[]>([]);
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');

	async function load(quiet = false) {
		if (!quiet) status = 'loading';
		try {
			const playlists = await getPersonalPlaylists();
			await keepingFocus(() => {
				items = playlists.map((entry) => toItem(entry)).filter((entry): entry is TvItem => !!entry);
				status = items.length ? 'ready' : 'empty';
			});
		} catch {
			// A quiet reload that fails leaves the list on screen.
			if (!quiet) status = 'error';
		}
	}

	onMount(() => {
		void load();
		return onReturnAfterAway(() => {
			expirePersonalPlaylists();
			void load(true);
		});
	});
</script>

<div class="tv-page" class:tv-page-embedded={embedded}>
	{#if !embedded}<div class="tv-page-title">{$_('newUi.playlists')}</div>{/if}
	{#if status === 'ready'}
		<Grid {items} onselect={(item) => openItem(item)} />
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={() => load()} />
	{/if}
</div>
