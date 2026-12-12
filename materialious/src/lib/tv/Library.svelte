<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import History from './History.svelte';
	import Playlists from './Playlists.svelte';
	import Tabs from './Tabs.svelte';

	let { tab = 'history' }: { tab?: 'history' | 'playlists' } = $props();

	// svelte-ignore state_referenced_locally -- the opening tab; picking one changes it from here on
	let active = $state<'history' | 'playlists'>(tab);
	const tabs = $derived([
		{ id: 'history', label: $_('newUi.history') },
		{ id: 'playlists', label: $_('newUi.playlists') }
	]);
</script>

<div class="tv-page">
	<div class="tv-page-title">{$_('tv.library')}</div>
	<Tabs {tabs} {active} onpick={(id) => (active = id as 'history' | 'playlists')} />
	{#key active}
		{#if active === 'history'}<History embedded />{:else}<Playlists embedded />{/if}
	{/key}
</div>
