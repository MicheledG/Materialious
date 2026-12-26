<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ListMusic from '@lucide/svelte/icons/list-music';
	import Settings from '@lucide/svelte/icons/settings';
	import Tv from '@lucide/svelte/icons/tv';
	import Users from '@lucide/svelte/icons/users';
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { getPersonalPlaylists, getWatchHistory } from '#lib/api/index';
	import type { PlaylistPage, VideoWatchHistory } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import { currentId, GUEST_PROFILE_ID, pickerRows, type Book } from '#lib/newui/book';
	import PlaylistCard from '#lib/newui/PlaylistCard.svelte';
	import LoadError from '#lib/newui/LoadError.svelte';
	import ProfileAvatar from '#lib/newui/ProfileAvatar.svelte';
	import ProfileMenu from '#lib/newui/ProfileMenu.svelte';
	import { pinsStore } from '#lib/newui/state';
	import { countLabel, shellSession } from '#lib/newui/tools';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Item from '#lib/newui/ui/item/index.js';
	import { Skeleton } from '#lib/newui/ui/skeleton/index.js';
	import VideoCard from '#lib/newui/VideoCard.svelte';

	const SHELF = 12;

	const book = $derived<Book>({
		profiles: $profilesStore,
		activeId: $activeProfileIdStore,
		pins: $pinsStore
	});
	const guest = $derived(!$shellSession.accountLoggedIn || currentId(book) === GUEST_PROFILE_ID);
	const name = $derived(
		guest
			? $_('newUi.guest')
			: (pickerRows(book, $_('newUi.account')).find((row) => row.active)?.label ?? '')
	);
	const tools = $derived($shellSession.tools);

	let history = $state<VideoWatchHistory[] | undefined>();
	let playlists = $state<PlaylistPage[] | undefined>();

	let historyFailed = $state(false);
	let playlistsFailed = $state(false);

	function loadHistory() {
		historyFailed = false;
		getWatchHistory()
			.then((videos) => (history = videos.slice(0, SHELF)))
			.catch(() => (historyFailed = true));
	}

	function loadPlaylists() {
		playlistsFailed = false;
		getPersonalPlaylists()
			.then((lists) => (playlists = lists))
			.catch(() => (playlistsFailed = true));
	}

	onMount(() => {
		loadHistory();
		loadPlaylists();
	});
</script>

{#snippet shelfHeading(label: string, href: string)}
	<h2>
		<a
			{href}
			class="focus-visible:ring-ring/50 flex min-h-11 items-center justify-between rounded-md text-base font-semibold focus-visible:ring-[3px] focus-visible:outline-none"
		>
			{label}<ChevronRight class="size-5" />
		</a>
	</h2>
{/snippet}

{#snippet skeletons()}
	{#each [0, 1, 2] as index (index)}
		<Skeleton class="h-40 w-44 shrink-0 rounded-xl" />
	{/each}
{/snippet}

{#snippet row(label: string, icon: typeof Bell, onclick: () => void, count?: number)}
	{@const Icon = icon}
	<Item.Root size="sm" class="min-h-12 px-1 text-start">
		{#snippet child({ props })}
			<button type="button" {...props} {onclick}>
				<Item.Media variant="icon"><Icon /></Item.Media>
				<Item.Content><Item.Title>{label}</Item.Title></Item.Content>
				{#if count}<Badge>{countLabel(count)}</Badge>{/if}
			</button>
		{/snippet}
	</Item.Root>
{/snippet}

<div data-slot="you" class="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4">
	<div class="flex items-center gap-3">
		<ProfileAvatar label={name} {guest} size="lg" />
		<h1 class="min-w-0 flex-1 truncate text-xl font-semibold">{name}</h1>
		<ProfileMenu
			accountLoggedIn={$shellSession.accountLoggedIn}
			onLogin={$shellSession.onLogin}
			profilesOnly
		>
			{#snippet trigger({ props })}
				<Button {...props} variant="secondary">{$_('newUi.profiles')}<ChevronDown /></Button>
			{/snippet}
		</ProfileMenu>
	</div>

	{#if !history || history.length > 0}
		<section>
			{@render shelfHeading($_('newUi.history'), resolve('/(app)/history'))}
			<div class="-mx-4 flex gap-3 overflow-x-auto px-4 py-1 [scrollbar-width:none]">
				{#if history}
					{#each history as video (video.videoId)}
						<div class="w-44 shrink-0"><VideoCard video={video as ThumbnailVideo} small /></div>
					{/each}
				{:else if historyFailed}
					<div class="w-full"><LoadError onretry={loadHistory} /></div>
				{:else}
					{@render skeletons()}
				{/if}
			</div>
		</section>
	{/if}

	{#if !playlists || playlists.length > 0}
		<section>
			{@render shelfHeading($_('newUi.playlists'), resolve('/(app)/playlists'))}
			<div class="-mx-4 flex gap-3 overflow-x-auto px-4 py-1 [scrollbar-width:none]">
				{#if playlists}
					{#each playlists as playlist (playlist.playlistId)}
						<div class="w-44 shrink-0"><PlaylistCard {playlist} /></div>
					{/each}
				{:else if playlistsFailed}
					<div class="w-full"><LoadError onretry={loadPlaylists} /></div>
				{:else}
					{@render skeletons()}
				{/if}
			</div>
		</section>
	{/if}

	<div class="flex flex-col">
		{#if tools}
			{#if tools.notifications}
				{@render row(
					$_('layout.notifications'),
					Bell,
					tools.notifications.onOpen,
					tools.notifications.count
				)}
			{/if}
			{@render row($_('queue.header'), ListMusic, tools.onQueue, tools.queueCount)}
			{#if tools.remote}{@render row($_('remote.header'), Tv, tools.remote.onOpen)}{/if}
			{#if tools.watchParty}
				{@render row($_('watchParty.header'), Users, tools.watchParty.onOpen)}
			{/if}
		{/if}
		<Item.Root size="sm" class="min-h-12 px-1">
			{#snippet child({ props })}
				<a {...props} href={resolve('/(app)/settings')}>
					<Item.Media variant="icon"><Settings /></Item.Media>
					<Item.Content><Item.Title>{$_('newUi.settings')}</Item.Title></Item.Content>
				</a>
			{/snippet}
		</Item.Root>
	</div>
</div>
