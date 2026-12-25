<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { getWatchHistory } from '#lib/api/index';
	import Grid from './Grid.svelte';
	import Status from './Status.svelte';
	import { toItem, type TvItem } from './items';
	import { openItem } from './open';
	import { cardItems, currentScreen, removedHistory, stack } from './nav';
	import { focusCardAt } from './scroll';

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
			const history = await getWatchHistory({ page: page + 1 });
			page++;
			if (history.length === 0) done = true;
			// A video watched meanwhile pushes one already shown onto this page.
			const known = new Set(items.map((entry) => entry.id));
			items = [
				...items,
				...history
					.map((entry) => toItem(entry))
					.filter((entry): entry is TvItem => !!entry && !known.has(entry.id))
			];
		} catch {
			// Not the end of the list: the next card reached asks again.
		} finally {
			loadingMore = false;
		}
	}

	onMount(() => void load());

	$effect(() => {
		const gone = $removedHistory?.id;
		// Reading `items` here would make the effect depend on what it writes.
		if (gone)
			untrack(() => {
				const at = items.findIndex((entry) => entry.id === gone);
				if (at < 0) return;
				items = items.filter((entry) => entry.id !== gone);
				if (!items.length) status = 'empty';
				else void tick().then(() => focusCardAt(at));
			});
	});

	// This screen stays under the player: coming back, the newest page is read again, quietly.
	let watched = '';
	let timer: ReturnType<typeof setTimeout> | undefined;
	let destroyed = false;
	onDestroy(() => {
		destroyed = true;
		clearTimeout(timer);
	});

	const shown = () => !destroyed && ['library', 'history'].includes(currentScreen()?.kind ?? '');

	/** The video on a card, if the element is one. */
	const videoOn = (element: Element | null | undefined) =>
		element ? cardItems.get(element)?.id : undefined;

	$effect(() => {
		const entry = $stack[$stack.length - 1];
		if (entry?.kind === 'watch') watched = entry.videoId;
		else if (watched && (entry?.kind === 'library' || entry?.kind === 'history')) {
			const id = watched;
			watched = '';
			const from = videoOn(entry.returnFocus);
			// The player saves its progress as it closes; give that a moment to arrive.
			clearTimeout(timer);
			timer = setTimeout(() => void refresh(id, from), 600);
		}
	});

	/** `from` is the card the video was opened from, where focus came back to. */
	async function refresh(id: string, from?: string) {
		if (!shown()) return;
		try {
			const history = await getWatchHistory({ page: 0 });
			if (!shown()) return;
			const held = videoOn(document.activeElement);
			// A viewer who has moved to another card stays on it; otherwise focus follows the video.
			const keep = held && from && held !== from ? held : id;
			const fresh = history
				.map((entry) => toItem(entry))
				.filter((entry): entry is TvItem => !!entry);
			const known = new Set(fresh.map((entry) => entry.id));
			// The older pages already loaded stay: the viewer may be on one of them.
			items =
				history.length < 100 ? fresh : [...fresh, ...items.filter((entry) => !known.has(entry.id))];
			status = items.length ? 'ready' : 'empty';
			const at = items.findIndex((entry) => entry.id === keep);
			await tick();
			const active = document.activeElement;
			// Not if the viewer has moved on to the tabs or the rail meanwhile.
			if (at >= 0 && (active === document.body || active?.classList.contains('tv-card')))
				focusCardAt(at);
		} catch {
			// What is on screen stays.
		}
	}
</script>

<div class="tv-page" class:tv-page-embedded={embedded}>
	{#if !embedded}<div class="tv-page-title">{$_('newUi.history')}</div>{/if}
	{#if status === 'ready'}
		<Grid {items} onselect={(item) => openItem(item)} onmore={more} />
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={load} />
	{/if}
</div>
