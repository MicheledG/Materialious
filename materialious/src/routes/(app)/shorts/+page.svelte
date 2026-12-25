<script lang="ts">
	import { page } from '$app/state';
	import ShortsPager from '#lib/components/ShortsPager.svelte';
</script>

<ShortsPager
	start={page.url.searchParams.get('v')}
	channel={page.url.searchParams.get('channel')}
/>
