<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { getSearch, getSearchSuggestions } from '#lib/api/index';
	import type { SearchOptions, SearchResults } from '#lib/api/model';
	import { isItemFiltered } from '#lib/filtering/index';
	import {
		interfaceSearchHistoryEnabled,
		interfaceSearchSuggestionsStore,
		searchHistoryStore
	} from '#lib/store';
	import Icon from './Icon.svelte';
	import Keyboard from './Keyboard.svelte';
	import Grid from './Grid.svelte';
	import { toItem, type TvItem } from './items';
	import { openItem } from './open';

	let { initial = '' }: { initial?: string } = $props();

	let query = $state(initial);
	let suggestions = $state<string[]>([]);
	let results = $state<TvItem[]>([]);
	let phase = $state<'idle' | 'loading' | 'ready' | 'empty' | 'error'>('idle');
	let page = 1;
	let continuation: (() => Promise<SearchResults>) | undefined;
	let searched = '';
	let suggestTimer: ReturnType<typeof setTimeout> | undefined;
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	let serial = 0;
	// Every card reached near the end asks for more: one page at a time, until there are none.
	let done = false;
	let loadingMore = -1;
	let resultsElement: HTMLElement | undefined = $state();

	const options: SearchOptions = { type: 'all', sort_by: 'relevance' };

	const shown = $derived(
		query.trim() === '' ? $searchHistoryStore.slice(0, 6) : suggestions.slice(0, 6)
	);

	function convert(list: SearchResults): TvItem[] {
		const items: TvItem[] = [];
		for (const entry of list) {
			if (isItemFiltered(entry as never)) continue;
			const item = toItem(entry);
			if (item) items.push(item);
		}
		return items;
	}

	async function run(text: string, focusResults = false) {
		const trimmed = text.trim();
		// Typing waits for a second letter; a search that was asked for runs as it is.
		if (!trimmed || (trimmed.length < 2 && !focusResults)) {
			results = [];
			phase = 'idle';
			return;
		}
		const mine = ++serial;
		phase = 'loading';
		searched = trimmed;
		page = 1;
		done = false;
		try {
			const found = await getSearch(trimmed, { ...options, page: '1' });
			if (mine !== serial) return;
			continuation = found.getContinuation;
			results = convert(found);
			phase = results.length ? 'ready' : 'empty';
			if (focusResults && results.length) {
				await tick();
				resultsElement?.querySelector<HTMLElement>('.tv-card')?.focus();
			}
		} catch {
			if (mine === serial) phase = 'error';
		}
	}

	async function more() {
		if (phase !== 'ready' || done || loadingMore === serial) return;
		const mine = serial;
		loadingMore = mine;
		try {
			let next: SearchResults;
			if (continuation) {
				next = await continuation();
				if (mine !== serial) return;
				continuation = next.getContinuation;
				if (!continuation) done = true;
			} else {
				next = await getSearch(searched, { ...options, page: String(page + 1) });
				if (mine === serial) page++;
			}
			if (mine !== serial) return;
			if (next.length === 0) {
				done = true;
				return;
			}
			const seen = new Set(results.map((item) => item.kind + item.id));
			results = [...results, ...convert(next).filter((item) => !seen.has(item.kind + item.id))];
		} catch {
			// Not the end of the list: the next card reached asks again.
		} finally {
			if (loadingMore === mine) loadingMore = -1;
		}
	}

	function remember(text: string) {
		if (!$interfaceSearchHistoryEnabled) return;
		const trimmed = text.trim();
		const past = $searchHistoryStore.filter((entry) => entry !== trimmed);
		searchHistoryStore.set([trimmed, ...past].slice(0, 15));
	}

	function submit(text = query) {
		const trimmed = text.trim();
		if (!trimmed) return;
		query = trimmed;
		remember(trimmed);
		clearTimeout(searchTimer);
		void run(trimmed, true);
	}

	// Results follow the typing, once it rests; suggestions come sooner.
	$effect(() => {
		const text = query;
		clearTimeout(suggestTimer);
		clearTimeout(searchTimer);
		if (!text.trim()) {
			suggestions = [];
			results = [];
			phase = 'idle';
			searched = '';
			// An answer still on its way is for words no longer in the box.
			serial++;
			return;
		}
		if ($interfaceSearchSuggestionsStore) {
			suggestTimer = setTimeout(async () => {
				try {
					const found = await getSearchSuggestions(text.trim());
					if (text === query) suggestions = found.suggestions;
				} catch {
					suggestions = [];
				}
			}, 300);
		}
		if (text.trim().length > 1 && text.trim() !== searched)
			searchTimer = setTimeout(() => void run(text), 900);
	});

	onMount(() => {
		if (initial) void run(initial);
	});

	onDestroy(() => {
		clearTimeout(suggestTimer);
		clearTimeout(searchTimer);
	});
</script>

<div class="tv-search">
	<div class="tv-search-left">
		<div class="tv-search-box">
			<Icon name="search" size={44} />
			<span class="tv-search-text">{query}<span class="tv-caret"></span></span>
		</div>
		<Keyboard bind:value={query} submitLabel={$_('newUi.search')} onsubmit={() => submit()} />
		<div class="tv-suggest">
			{#each shown as text (text)}
				<button class="tv-suggest-row" onclick={() => submit(text)}>
					<Icon name={query.trim() === '' ? 'history' : 'search'} size={36} />
					<span>{text}</span>
				</button>
			{/each}
		</div>
	</div>
	<div class="tv-search-right" bind:this={resultsElement}>
		{#if phase === 'ready'}
			<Grid items={results} columns={2} onselect={(item) => openItem(item)} onmore={more} />
		{:else if phase === 'loading'}
			<div class="tv-status"><span class="tv-spinner"></span></div>
		{:else if phase === 'empty'}
			<div class="tv-status"><div class="tv-status-text">{$_('tv.noResults')}</div></div>
		{:else if phase === 'error'}
			<div class="tv-status"><div class="tv-status-text">{$_('tv.loadFailed')}</div></div>
		{/if}
	</div>
</div>
