<script lang="ts">
	import { onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { getFeed, getPopular, getWatchHistory } from '#lib/api/index';
	import { isItemFiltered } from '#lib/filtering/index';
	import { extractUniqueId, type FeedItems } from '#lib/feed';
	import { activeProfileIdStore } from '#lib/profiles/store';
	import { GUEST_PROFILE_ID } from '#lib/profiles/credentialKeys';
	import Avatar from './Avatar.svelte';
	import Card from './Card.svelte';
	import Status from './Status.svelte';
	import Thumb from './Thumb.svelte';
	import { toItem, type TvItem } from './items';
	import { openItem } from './open';
	import { setOffset } from './scroll';

	type Row = { id: string; title: string; items: TvItem[] };

	let rows = $state<Row[]>([]);
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');
	let hero = $state<TvItem | undefined>();
	let body: HTMLElement | undefined = $state();
	let scrolled = $state(false);
	let heroTimer: ReturnType<typeof setTimeout> | undefined;

	const guest = $derived($activeProfileIdStore === GUEST_PROFILE_ID);

	function unique(list: FeedItems): TvItem[] {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local lookup, not state
		const seen = new Set<string>();
		const result: TvItem[] = [];
		for (const entry of list) {
			const id = extractUniqueId(entry);
			if (seen.has(id) || isItemFiltered(entry)) continue;
			seen.add(id);
			const item = toItem(entry);
			if (item) result.push(item);
		}
		return result;
	}

	async function load() {
		status = 'loading';
		try {
			const next: Row[] = [];
			if (guest) {
				next.push({ id: 'trending', title: $_('tv.trending'), items: unique(await getPopular()) });
			} else {
				const [feed, history, popular] = await Promise.all([
					getFeed(100, 1),
					getWatchHistory().catch(() => []),
					getPopular().catch(() => [])
				]);
				next.push({
					id: 'subs',
					title: $_('tv.newFromSubscriptions'),
					items: unique([...feed.notifications, ...feed.videos])
				});
				const resume = history
					.filter((entry) => entry.progress > 10 && entry.progress < entry.lengthSeconds - 20)
					.map((entry) => toItem(entry))
					.filter((entry): entry is TvItem => !!entry);
				next.push({ id: 'continue', title: $_('tv.continueWatching'), items: resume });
				next.push({ id: 'trending', title: $_('tv.trending'), items: unique(popular) });
			}
			rows = next.filter((row) => row.items.length > 0);
			hero = rows[0]?.items[0];
			status = rows.length ? 'ready' : 'empty';
		} catch {
			status = 'error';
		}
	}

	onMount(() => void load());

	// Where the focused row's heading sits once focus is below the first row: the
	// first row keeps the hero above it, every other row is held at this height.
	const ANCHOR = 90;

	// The hero follows focus, but only once focus has rested: repainting a
	// full-screen picture at key-repeat speed is more than the TV's engine does.
	function follow(item: TvItem, rowIndex: number) {
		clearTimeout(heroTimer);
		heroTimer = setTimeout(() => (hero = item), 400);
		if (!body) return;
		const heading = body.querySelectorAll<HTMLElement>('.tv-row-title')[rowIndex];
		const offset = rowIndex === 0 || !heading ? 0 : Math.max(0, heading.offsetTop - ANCHOR);
		setOffset(body, 'y', offset);
		scrolled = offset > 0;
	}

	function onfocusin(event: FocusEvent) {
		const target = event.target as HTMLElement;
		const card = target.closest('.tv-card') as HTMLElement | null;
		if (!card) return;
		const rowElement = card.closest('.tv-row') as HTMLElement | null;
		if (!rowElement) return;
		const rowIndex = Number(rowElement.dataset.row);
		const itemIndex = Number((card.closest('.tv-row-cell') as HTMLElement | null)?.dataset.index);
		const item = rows[rowIndex]?.items[itemIndex];
		if (item) follow(item, rowIndex);
	}
</script>

<div class="tv-home" class:tv-home-scrolled={scrolled} {onfocusin}>
	{#if status === 'ready'}
		<div class="tv-home-body" bind:this={body}>
		<div class="tv-hero">
			{#if hero?.thumb}<Thumb src={hero.thumb} className="tv-hero-art" />{/if}
			<div class="tv-hero-shade"></div>
			{#if hero}
				<div class="tv-hero-text">
					<div class="tv-hero-title">{hero.title}</div>
					<div class="tv-hero-channel">
						<Avatar label={hero.channel} size={48} />
						<span>{hero.channel}</span>
					</div>
					<div class="tv-hero-meta">{[hero.stats, hero.duration].filter(Boolean).join(' · ')}</div>
				</div>
			{/if}
		</div>
		{#each rows as row, rowIndex (row.id)}
			<div class="tv-row-title">{row.title}</div>
			<div class="tv-row" data-row={rowIndex}>
				<div class="tv-row-track">
					{#each row.items as item, index (item.id)}
						<div class="tv-row-cell" data-index={index}>
							<Card {item} onselect={(entry) => openItem(entry)} />
						</div>
					{/each}
				</div>
			</div>
		{/each}
		<div class="tv-row-end"></div>
		</div>
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={load} skeleton="home" />
	{/if}
</div>
