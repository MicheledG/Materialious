<script lang="ts">
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { _ } from '#lib/i18n/index';
	import { Button } from '#lib/newui/ui/button/index.js';

	// Without a handler of its own, Retry loads the page's address again.
	let {
		onretry = () => void goto(page.url.href, { replace: true, refreshAll: true })
	}: { onretry?: () => void } = $props();
</script>

<div data-slot="load-error" role="alert" class="flex flex-col items-center gap-3 p-8 text-center">
	<p class="text-muted-foreground text-sm">{$_('newUi.loadFailed')}</p>
	<Button variant="secondary" onclick={onretry}><RotateCcw />{$_('player.retry')}</Button>
</div>
