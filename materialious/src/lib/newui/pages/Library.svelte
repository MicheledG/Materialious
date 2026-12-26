<script lang="ts">
	import { onMount } from 'svelte';
	import { getPersonalPlaylists, getWatchHistory } from '#lib/api/index';
	import type { PlaylistPage, VideoWatchHistory } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import * as Tabs from '#lib/newui/ui/tabs/index.js';
	import LoadError from '#lib/newui/LoadError.svelte';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import History from './History.svelte';
	import Playlists from './Playlists.svelte';
	import SavedList from './SavedList.svelte';

	type TabId = 'history' | 'watchLater' | 'liked' | 'playlists';
	let tab = $state<TabId>('history');
	let history = $state<VideoWatchHistory[] | undefined>();
	let playlists = $state<PlaylistPage[] | undefined>();
	let failed = $state(false);
	let playlistsFailed = $state(false);

	function loadHistory() {
		failed = false;
		getWatchHistory()
			.then((videos) => (history = videos))
			.catch(() => (failed = true));
	}

	function loadPlaylists() {
		playlistsFailed = false;
		getPersonalPlaylists()
			.then((list) => (playlists = list))
			.catch(() => (playlistsFailed = true));
	}

	onMount(() => {
		loadHistory();
		loadPlaylists();
	});
</script>

<div data-slot="library" class="flex flex-col gap-2 p-4">
	<Tabs.Root value={tab} onValueChange={(value) => (tab = value as TabId)}>
		<Tabs.List variant="line" class="w-full justify-start overflow-x-auto">
			<Tabs.Trigger value="history" class="flex-none px-3">{$_('newUi.history')}</Tabs.Trigger>
			<Tabs.Trigger value="watchLater" class="flex-none px-3">{$_('newUi.watchLater')}</Tabs.Trigger
			>
			<Tabs.Trigger value="liked" class="flex-none px-3">{$_('newUi.liked')}</Tabs.Trigger>
			<Tabs.Trigger value="playlists" class="flex-none px-3">{$_('newUi.playlists')}</Tabs.Trigger>
		</Tabs.List>
		<Tabs.Content value="history">
			{#if history}
				<History data={{ videos: history }} />
			{:else if failed}
				<LoadError onretry={loadHistory} />
			{:else}
				<div class="flex justify-center py-8"><Spinner /></div>
			{/if}
		</Tabs.Content>
		<Tabs.Content value="watchLater"><SavedList which="watchLater" /></Tabs.Content>
		<Tabs.Content value="liked"><SavedList which="liked" /></Tabs.Content>
		<Tabs.Content value="playlists">
			{#if playlists}
				<Playlists data={{ playlists }} />
			{:else if playlistsFailed}
				<LoadError onretry={loadPlaylists} />
			{:else}
				<div class="flex justify-center py-8"><Spinner /></div>
			{/if}
		</Tabs.Content>
	</Tabs.Root>
</div>
