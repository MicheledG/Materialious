<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { addToast } from '#lib/components/Toast.svelte';
	import Player from '#lib/components/player/Player.svelte';
	import Share from '#lib/components/Share.svelte';
	import { getBestLandscapeThumbnail, imageHandleCors } from '#lib/images';
	import { _ } from '#lib/i18n/index';
	import { newInterfaceActive } from '#lib/newui/state';
	import { isContentFiltered } from '#lib/filtering/index';
	import { channelCacheStore, filterContentListStore, playerState } from '#lib/store';
	import { getChannelContent } from '#lib/api/index';
	import { nextChannelPage } from '#lib/channelPaging';
	import { startIndex, withoutRepeats } from '#lib/shorts/shelf';
	import {
		ensureChannelShorts,
		ensureSubscriptionFeed,
		channelLeft,
		pagerShorts,
		readChannelShorts,
		type ChannelShorts
	} from '#lib/shorts/store';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import { getWatchDetails } from '#lib/watch';
	import { canSaveToWatchLater, saveToWatchLater } from '#lib/watchLater';

	let {
		start = null,
		channel = null
	}: {
		start?: string | null;
		/** Pages through this channel's Shorts in place of the subscriptions'. */
		channel?: string | null;
	} = $props();

	const channelName = $derived(channel ? $channelCacheStore[channel]?.channel?.author : undefined);
	let opened = $state<ChannelShorts | undefined>(
		untrack(() => (channel ? channelLeft(channel) : undefined))
	);
	// The clip asked for was not in the list when the page opened: it stays first, and the list
	// that comes after it does not move it away from under the viewer.
	let pinned = $state(false);
	let ended = false;
	let asking = false;

	// What failed is asked for again while the pager is open: at the last clip no swipe would do it.
	let waiting: ReturnType<typeof setTimeout> | undefined;
	// Set when the pager closes: a request still on its way then must not start asking again.
	let gone = false;
	function again(ask: () => void) {
		if (gone) return;
		clearTimeout(waiting);
		waiting = setTimeout(ask, 5000);
	}

	// What an empty list means: the list is on its way, holds nothing, or could not be read.
	let listStatus = $state<'loading' | 'ready' | 'failed'>('loading');
	function readList() {
		const id = channel;
		const read = id
			? readChannelShorts(id).then((found) => void (opened = found))
			: ensureSubscriptionFeed().then(ensureChannelShorts);
		read
			.then(() => (listStatus = 'ready'))
			.catch(() => {
				listStatus = 'failed';
				// Beside clips of the feed the channels' own can wait for the next visit.
				if (id || clips.length === 0) again(readList);
			});
	}
	function retryList() {
		listStatus = 'loading';
		readList();
	}

	async function moreOfChannel() {
		const list = opened;
		if (!list || ended || asking) return;
		asking = true;
		try {
			const page = await nextChannelPage(
				list.content,
				list.channelId,
				{ type: 'shorts', sortBy: list.sortBy },
				getChannelContent
			);
			ended = page.ended;
			if (page.more && 'videos' in page.more)
				list.content.videos = [...list.content.videos, ...page.more.videos];
		} catch {
			again(() => void moreOfChannel());
		}
		asking = false;
	}

	type Clip = { videoId: string; title: string; author: string; authorId?: string; cover: string };

	// The rules that hide a clip in the channel's grid hide it here.
	const channelClips = $derived.by(() => {
		void $filterContentListStore;
		return withoutRepeats(opened?.content.videos ?? []).filter((clip) => !isContentFiltered(clip));
	});
	const source = $derived<{ videoId?: string }[]>(channel ? channelClips : $pagerShorts);
	const listed = (id: string | null) => source.some((entry) => entry.videoId === id);

	const clips = $derived.by<Clip[]>(() => {
		const list = source.map((entry) => {
			const video = entry as ThumbnailVideo;
			return {
				videoId: video.videoId,
				title: video.title,
				// A channel's Shorts tab names no channel.
				author: video.author || channelName || '',
				authorId: ('authorId' in video && video.authorId) || channel || undefined,
				cover:
					'thumbnail' in video ? video.thumbnail : getBestLandscapeThumbnail(video.videoThumbnails)
			};
		});
		// A link to one Short plays it even when the feed has not got it (or has not loaded yet).
		const wanted = list.find((clip) => clip.videoId === start);
		if (!start || (wanted && !pinned)) return list;
		return [
			wanted ?? { videoId: start, title: '', author: '', authorId: undefined, cover: '' },
			...list.filter((clip) => clip !== wanted)
		];
	});

	let scroller: HTMLElement | undefined = $state();
	let active = $state(-1);
	let started = false;
	let details = $state<Record<string, Awaited<ReturnType<typeof getWatchDetails>> | 'failed'>>({});
	let playerElement = $state<HTMLMediaElement | undefined>();
	let paused = $state(false);

	// The fixed layer must not sit inside a container the page lays out (container queries
	// contain fixed children), so it lives directly under the body.
	function toBody(node: HTMLElement) {
		document.body.append(node);
		return { destroy: () => node.remove() };
	}

	const current = $derived(clips[active]);
	const data = $derived(current ? details[current.videoId] : undefined);

	const loading: Record<string, boolean> = {};

	async function load(id: string) {
		// A clip that failed is asked for again the next time it is on screen.
		if (loading[id] || (details[id] && details[id] !== 'failed')) return;
		loading[id] = true;
		delete details[id];
		try {
			const found = await getWatchDetails(
				id,
				{ searchParams: new URLSearchParams() },
				{ comments: false }
			);
			details[id] = found;
		} catch {
			details[id] = 'failed';
		}
		delete loading[id];
	}

	$effect(() => {
		const clip = clips[active];
		// Untracked: a failure written by `load` must not ask again by itself.
		if (clip) untrack(() => void load(clip.videoId));
	});

	// Three clips from the end the channel's next page is asked for.
	$effect(() => {
		if (channel && opened && active >= clips.length - 3) untrack(() => void moreOfChannel());
	});

	// First layout: land on the clip asked for, then follow the scrolling.
	$effect(() => {
		if (started || !scroller || clips.length === 0) return;
		started = true;
		pinned = !untrack(() => listed(start));
		const at = startIndex(
			clips.map((clip) => clip.videoId),
			start
		);
		active = at;
		void tick().then(() => scroller?.children[at]?.scrollIntoView({ block: 'start' }));
	});

	$effect(() => {
		const root = scroller;
		if (!root) return;
		void clips.length;
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries)
					if (entry.isIntersecting && entry.intersectionRatio >= 0.6)
						active = Number((entry.target as HTMLElement).dataset.index);
			},
			{ root, threshold: [0.6] }
		);
		for (const child of root.children) observer.observe(child);
		return () => observer.disconnect();
	});

	$effect(() => {
		const element = playerElement;
		if (!element) {
			paused = false;
			return;
		}
		const sync = () => (paused = element.paused);
		element.addEventListener('play', sync);
		element.addEventListener('pause', sync);
		sync();
		return () => {
			element.removeEventListener('play', sync);
			element.removeEventListener('pause', sync);
		};
	});

	function toggle() {
		if (!playerElement) return;
		if (playerElement.paused) void playerElement.play().catch(() => undefined);
		else playerElement.pause();
	}

	function step(by: 1 | -1) {
		const next = scroller?.children[active + by];
		if (next) next.scrollIntoView({ block: 'start', behavior: 'smooth' });
	}

	function close() {
		if (history.length > 1) history.back();
		else void goto(resolve('/(app)'));
	}

	async function later() {
		if (!current) return;
		try {
			const list = await saveToWatchLater(current.videoId);
			if (list)
				addToast({ data: { text: $_('watchLater.saved', { name: list.title }), icon: 'done' } });
		} catch {
			addToast({ data: { text: $_('newUi.saveFailed'), icon: 'error' } });
		}
	}

	// The new interface's actions, loaded only with it (docs/NEW-UI.md, "Isolation").
	let ShortsActions = $state<typeof import('#lib/newui/ShortsActions.svelte').default | null>(null);
	$effect(() => {
		if ($newInterfaceActive && !import.meta.env.TIZEN_BUILD && !ShortsActions)
			void import('#lib/newui/ShortsActions.svelte').then(
				(module) => (ShortsActions = module.default)
			);
	});

	const near = (index: number) => Math.abs(index - active) <= 1;

	onMount(() => {
		// A video on the watch page or in the miniplayer stops: one video plays.
		playerState.set(undefined);
		if (!opened) readList();
		const onKey = (event: KeyboardEvent) => {
			// A menu or the comments over the clip take the key first.
			if (event.defaultPrevented) return;
			if (event.key === 'Escape') return close();
			if ((event.target as Element | null)?.closest('input, textarea, [role=dialog], [role=menu]'))
				return;
			if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
			event.preventDefault();
			step(event.key === 'ArrowDown' ? 1 : -1);
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	});

	onDestroy(() => {
		gone = true;
		clearTimeout(waiting);
		playerElement?.pause();
	});
</script>

<div class="shorts" class:new-ui={$newInterfaceActive} use:toBody data-testid="shorts-pager">
	<button type="button" class="close" aria-label={$_('shorts.close')} onclick={close}>
		<svg
			viewBox="0 0 24 24"
			width="24"
			height="24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg
		>
	</button>
	{#if clips.length > 0}
		<!-- The list speaks for itself. -->
	{:else if opened || listStatus === 'ready'}
		<p class="empty">{$_(channel ? 'tv.nothingYet' : 'shorts.empty')}</p>
	{:else if listStatus === 'failed'}
		<div class="status" role="alert">
			<p>{$_('newUi.loadFailed')}</p>
			<button type="button" onclick={retryList}>{$_('player.retry')}</button>
		</div>
	{:else}
		<div class="status"><progress class="circle large indeterminate"></progress></div>
	{/if}
	<div class="scroller" bind:this={scroller}>
		{#each clips as clip, index (clip.videoId)}
			{@const known = index === active && data && data !== 'failed' ? data.video : undefined}
			{@const title = clip.title || known?.title || ''}
			{@const author = clip.author || known?.author || ''}
			{@const authorId = clip.authorId || known?.authorId}
			<section class="slide" data-index={index} aria-label={clip.title}>
				<div class="stage">
					{#if index === active && data && data !== 'failed'}
						{#key clip.videoId}
							<div class="player">
								<Player short isEmbed bind:playerElement {data} />
							</div>
						{/key}
						<button
							type="button"
							class="tap"
							aria-label={paused ? $_('shorts.play') : $_('shorts.pause')}
							aria-pressed={paused}
							onclick={toggle}
						></button>
						{#if paused}
							<svg
								class="paused"
								viewBox="0 0 24 24"
								width="64"
								height="64"
								fill="currentColor"
								aria-hidden="true"><path d="M8 5v14l11-7z" /></svg
							>
						{/if}
					{:else if near(index) && clip.cover}
						{#await imageHandleCors(clip.cover) then source}
							{#if source}<img class="poster" src={source} alt="" />{/if}
						{/await}
					{/if}
					{#if index === active && data === 'failed'}
						<div class="status" role="alert">
							<p>{$_('newUi.loadFailed')}</p>
							<button type="button" onclick={() => void load(clip.videoId)}>
								{$_('player.retry')}
							</button>
						</div>
					{:else if index === active && !data}
						<div class="status"><progress class="circle large indeterminate"></progress></div>
					{/if}
				</div>
				{#if title || author}
					<div class="meta">
						<div class="text">
							{#if author}
								{#if authorId}
									<a href={resolve('/(app)/channel/[slug]', { slug: authorId })}>{author}</a>
								{:else}
									<span>{author}</span>
								{/if}
							{/if}
							<p>{title}</p>
						</div>
						{#if index === active}
							<div class="actions">
								{#if $newInterfaceActive}
									{#if ShortsActions}
										<ShortsActions
											videoId={clip.videoId}
											{authorId}
											{title}
											likeCount={data && data !== 'failed' ? data.video.likeCount : 0}
											onseek={(time) => {
												if (playerElement) playerElement.currentTime = time;
											}}
										/>
									{/if}
								{:else}
									<Share
										shares={[
											{
												type: 'materialious',
												path: resolve('/(app)/watch/[slug]', { slug: clip.videoId })
											},
											{ type: 'youtube', path: `/watch?v=${clip.videoId}` }
										]}
										classes="circle transparent"
										iconOnly={true}
									/>
									{#if canSaveToWatchLater()}
										<button
											class="circle transparent"
											aria-label={$_('watchLater.title')}
											onclick={later}
										>
											<i>watch_later</i>
										</button>
									{/if}
								{/if}
							</div>
						{/if}
					</div>
				{/if}
			</section>
		{/each}
	</div>
</div>

<style>
	.shorts {
		position: fixed;
		inset: 0;
		z-index: 999;
		background: #000;
		color: #fff;
	}

	.shorts.new-ui {
		z-index: 40;
	}

	.scroller {
		height: 100%;
		overflow-y: auto;
		overscroll-behavior: contain;
		scroll-snap-type: y mandatory;
		scrollbar-width: none;
	}

	.slide {
		position: relative;
		display: flex;
		justify-content: center;
		height: 100%;
		scroll-snap-align: start;
		scroll-snap-stop: always;
	}

	.stage {
		position: relative;
		width: 100%;
		max-width: calc(100dvh * 9 / 16);
		height: 100%;
		overflow: hidden;
	}

	.player,
	.poster {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}

	.poster {
		object-fit: cover;
	}

	.player :global(#player-container) {
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		aspect-ratio: auto;
		border-radius: 0;
	}

	.player :global(#player-controls),
	.player :global(#player-top-controls),
	.player :global(#mobile-time) {
		display: none !important;
	}

	/* A tap pauses and resumes; the vertical swipe still belongs to the pager. */
	.tap {
		position: absolute;
		inset: 0;
		z-index: 30;
		box-sizing: border-box;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: transparent;
		touch-action: pan-y;
	}

	/* No veil of a button over the whole picture. */
	.tap::after {
		display: none;
	}

	.paused {
		position: absolute;
		top: 50%;
		left: 50%;
		z-index: 31;
		translate: -50% -50%;
		padding: 1rem;
		border-radius: 50%;
		background: rgb(0 0 0 / 0.5);
		pointer-events: none;
	}

	.meta {
		position: absolute;
		right: 0;
		bottom: 0;
		left: 0;
		z-index: 32;
		display: flex;
		align-items: flex-end;
		gap: 0.5rem;
		max-width: calc(100dvh * 9 / 16);
		margin-inline: auto;
		padding: 2.5rem 0.75rem 1rem;
		background: linear-gradient(transparent, rgb(0 0 0 / 0.65));
		pointer-events: none;
	}

	.text {
		display: flex;
		align-items: flex-start;
		text-align: start;
		flex: 1;
		flex-direction: column;
		gap: 0.25rem;
		min-width: 0;
	}

	.text a {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.75rem;
		pointer-events: auto;
		color: inherit;
		font-weight: 600;
		text-decoration: none;
	}

	.text p {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		margin: 0;
		font-size: 0.875rem;
	}

	.actions {
		display: flex;
		pointer-events: auto;
	}

	.close {
		position: absolute;
		top: 0.5rem;
		left: 0.5rem;
		z-index: 40;
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: rgb(0 0 0 / 0.45);
		color: #fff;
	}

	.status {
		position: absolute;
		top: 50%;
		left: 0;
		right: 0;
		z-index: 33;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		transform: translateY(-50%);
	}

	.status button {
		min-height: 2.75rem;
		padding: 0 1rem;
		border: 0;
		border-radius: 1.375rem;
		background: #fff;
		color: #0f0f0f;
	}

	.empty {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		margin: 0;
	}
</style>
