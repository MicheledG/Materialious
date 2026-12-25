<script lang="ts">
	import { page } from '$app/state';
	import ShortsPager from '#lib/components/ShortsPager.svelte';
</script>

<!-- Each address gets a pager of its own: the history can go straight from one list to another. -->
{#key page.url.search}
	<ShortsPager
		start={page.url.searchParams.get('v')}
		channel={page.url.searchParams.get('channel')}
	/>
{/key}
