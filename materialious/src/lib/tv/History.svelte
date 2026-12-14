<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { getWatchHistory } from '#lib/api/index';
	import Grid from './Grid.svelte';
	import Status from './Status.svelte';
	import { toItem, type TvItem } from './items';
	import { openItem } from './open';
	import { removedHistory } from './nav';

	let { embedded = false }: { embedded?: boolean } = $props();

	let items = $state<TvItem[]>([]);
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');
	// The server counts pages from 0: asking for 1 first skips the newest hundred.
	let page = 0;
	let done = false;
	let loadingMore = false;

	async function load() {
		status = 'loading';
		page = 0;
		done = false;
		try {
			const history = await getWatchHistory({ page });
			items = history.map((entry) => toItem(entry)).filter((entry): entry is TvItem => !!entry);
			done = history.length < 100;
			status = items.length ? 'ready' : 'empty';
		} catch {
			status = 'error';
		}
	}

	async function more() {
		if (done || loadingMore) return;
		loadingMore = true;
		try {
			page++;
			const history = await getWatchHistory({ page });
			if (history.length === 0) done = true;
			items = [
				...items,
				...history.map((entry) => toItem(entry)).filter((entry): entry is TvItem => !!entry)
			];
		} catch {
			done = true;
		} finally {
			loadingMore = false;
		}
	}

	onMount(() => void load());

	$effect(() => {
		const gone = $removedHistory;
		// Reading `items` here would make the effect depend on what it writes.
		if (gone) untrack(() => (items = items.filter((entry) => entry.id !== gone)));
	});
</script>

<div class="tv-page" class:tv-page-embedded={embedded}>
	{#if !embedded}<div class="tv-page-title">{$_('newUi.history')}</div>{/if}
	{#if status === 'ready'}
		<Grid {items} onselect={(item) => openItem(item)} onmore={more} />
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={load} />
	{/if}
</div>
