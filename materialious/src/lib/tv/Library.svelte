<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import History from './History.svelte';
	import ListTab from './ListTab.svelte';
	import Playlists from './Playlists.svelte';
	import Tabs from './Tabs.svelte';

	type TabId = 'history' | 'watchLater' | 'liked' | 'playlists';
	let { tab = 'history' }: { tab?: TabId } = $props();

	// The opening tab; picking one changes it from here on.
	// svelte-ignore state_referenced_locally
	let active = $state<TabId>(tab);
	const tabs = $derived([
		{ id: 'history', label: $_('newUi.history') },
		{ id: 'watchLater', label: $_('tv.watchLater') },
		{ id: 'liked', label: $_('tv.liked') },
		{ id: 'playlists', label: $_('newUi.playlists') }
	]);
</script>

<div class="tv-page">
	<div class="tv-page-title">{$_('tv.library')}</div>
	<Tabs {tabs} {active} onpick={(id) => (active = id as TabId)} />
	{#key active}
		{#if active === 'history'}<History embedded />{:else if active === 'playlists'}<Playlists embedded />{:else}<ListTab which={active} />{/if}
	{/key}
</div>
