<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { expirePersonalPlaylists, getPersonalPlaylists } from '#lib/api/index';
	import { isItemFiltered } from '#lib/filtering/index';
	import { loadEntirePlaylist } from '#lib/playlist';
	import Grid from './Grid.svelte';
	import { onReturnAfterAway } from '#lib/returnAfterAway';
	import Status from './Status.svelte';
	import { toItem, type TvItem } from './items';
	import { openVideo, removedFromList } from './nav';
	import { focusCardAt, keepingFocus } from './scroll';
	import { findLiked } from '#lib/likedList';
	import { findWatchLater } from '#lib/watchLaterList';

	let { which }: { which: 'watchLater' | 'liked' } = $props();

	let items = $state<TvItem[]>([]);
	let listId = $state('');
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');

	async function load(quiet = false) {
		if (!quiet) status = 'loading';
		const gone = $removedFromList;
		try {
			const lists = await getPersonalPlaylists();
			const found = which === 'watchLater' ? findWatchLater(lists) : findLiked(lists);
			if (!found) {
				status = 'empty';
				return;
			}
			listId = found.playlistId;
			const playlist = await loadEntirePlaylist(found.playlistId, true);
			// Read before a card was removed here: it would bring the card back.
			if (quiet && gone !== $removedFromList) return;
			const next = playlist.videos
				.filter((video) => !isItemFiltered(video))
				.map((video) => {
					const item = toItem(video);
					if (item)
						item.entry = {
							listId: found.playlistId,
							indexId: video.indexId,
							watchLater: which === 'watchLater',
							liked: which === 'liked'
						};
					return item;
				})
				.filter((entry): entry is TvItem => !!entry);
			await keepingFocus(() => {
				items = next;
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

	$effect(() => {
		const gone = $removedFromList;
		if (!gone || gone.listId !== listId) return;
		untrack(() => {
			const at = items.findIndex((item) => item.entry?.indexId === gone.indexId);
			if (at < 0) return;
			items = items.filter((item) => item.entry?.indexId !== gone.indexId);
			if (!items.length) status = 'empty';
			void tick().then(() => {
				if (!focusCardAt(at))
					document.querySelector<HTMLElement>('.tv-screen-top .tv-tab-on')?.focus();
			});
		});
	});
</script>

<div class="tv-page tv-page-embedded">
	{#if status === 'ready'}
		<Grid {items} onselect={(item) => openVideo(item.id, listId)} />
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={() => load()} />
	{/if}
</div>
