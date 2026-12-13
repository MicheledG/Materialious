<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import Logo from '#lib/components/Logo.svelte';
	import Search from '#lib/components/Search.svelte';
	import { feedCacheStore, hideSearchStore, invidiousAuthStore } from '#lib/store';
	import { isAndroidTv } from '#lib/utils';
	import { onDestroy, onMount } from 'svelte';
	import ShortsShelf from '#lib/components/ShortsShelf.svelte';
	import { newInterfaceActive } from '#lib/newui/state';
	import { ensureSubscriptionFeed } from '#lib/shorts/store';
	import { get } from 'svelte/store';

	let { data } = $props();

	// Loaded on demand, never in the old interface's bundle path (docs/NEW-UI.md, "Isolation").
	let NewShelf = $state<typeof import('#lib/newui/ShortsShelf.svelte').default | null>(null);
	let NewHome = $state<typeof import('#lib/newui/NewHome.svelte').default | null>(null);
	$effect(() => {
		if ($newInterfaceActive && !import.meta.env.TIZEN_BUILD && !NewShelf) {
			void import('#lib/newui/ShortsShelf.svelte').then((module) => (NewShelf = module.default));
		}
		if (data.home && $newInterfaceActive && !import.meta.env.TIZEN_BUILD && !NewHome) {
			void import('#lib/newui/NewHome.svelte').then((module) => (NewHome = module.default));
		}
	});

	onMount(() => {
		if (data.home) return;
		void ensureSubscriptionFeed();
		if (data.popularDisabled) {
			if (isAndroidTv()) {
				if (get(invidiousAuthStore)) {
					goto(resolve('/(app)/subscriptions'), { replace: true });
					return;
				}
				goto(resolve('/(app)/search'), { replace: true });
				return;
			}
			hideSearchStore.set(true);
		}
	});

	onDestroy(() => {
		hideSearchStore.set(false);
	});
</script>

{#if data.home}
	{#if NewHome}<NewHome />{/if}
{:else if data.popularDisabled}
	<div class="center">
		<div class="space"></div>
		<Logo size="200px" />
		<h1>Materialious</h1>
		<Search />
	</div>
{:else}
	{#if $newInterfaceActive}
		{#if NewShelf}<NewShelf />{/if}
	{:else}
		<ShortsShelf />
	{/if}
	<ItemsList items={$feedCacheStore.popular ?? []} />
{/if}

<style>
	.center {
		height: 50%;
		display: flex;
		justify-content: center;
		align-items: center;
		flex-direction: column;
	}
</style>
