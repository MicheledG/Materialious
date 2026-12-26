<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { _ } from '#lib/i18n/index';

	let { children }: { children?: Snippet } = $props();

	// The message is the server's or a library's, in English: it goes to the console only.
	$effect(() => {
		if (page.error) console.error(page.status, page.error.message);
	});
</script>

<div class="error-page" role="alert">
	<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" aria-hidden="true"
		><path
			fill="currentColor"
			d="M480-420q-68 0-123.5 38.5T276-280h408q-25-63-80.5-101.5T480-420Zm-168-60 44-42 42 42 42-42-42-42 42-44-42-42-42 42-44-42-42 42 42 44-42 42 42 42Zm250 0 42-42 44 42 42-42-42-42 42-44-42-42-44 42-42-42-42 42 42 44-42 42 42 42ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-400Zm0 320q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Z"
		/></svg
	>
	{#if page.error}
		<p>{page.status === 404 ? $_('newUi.pageNotFound') : $_('newUi.loadFailed')}</p>
	{/if}
	{@render children?.()}
</div>

<style>
	.error-page {
		display: flex;
		align-items: center;
		flex-direction: column;
		text-align: center;
		padding: clamp(2rem, 8vw, 90px) 1rem;
		box-sizing: border-box;
		max-width: 100%;
	}
	.error-page > :global(* + *) {
		margin-top: 1.5rem;
	}
	.error-page svg {
		width: 96px;
		height: 96px;
		opacity: 0.6;
	}
	.error-page p {
		max-width: 100%;
		overflow-wrap: anywhere;
	}
</style>
