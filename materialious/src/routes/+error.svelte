<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import ErrorMsg from '#lib/components/ErrorMsg.svelte';
	import { _ } from '#lib/i18n/index';

	// This page is drawn outside the app's own layout, which is what clears the first screen.
	onMount(() => document.getElementById('boot-splash')?.remove());
</script>

<div class="screen">
	<ErrorMsg>
		<a class="button" href={resolve('/(app)')} data-sveltekit-reload>{$_('pages.home')}</a>
	</ErrorMsg>
</div>

<style>
	.screen {
		position: fixed;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: auto;
		background: var(--surface);
		color: var(--on-surface);
	}
</style>
