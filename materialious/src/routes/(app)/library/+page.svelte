<script lang="ts">
	import Lazy from '#lib/newui/Lazy.svelte';

	const load = import.meta.env.TIZEN_BUILD
		? undefined
		: () => import('#lib/newui/pages/Library.svelte');
</script>

<Lazy {load} />
