<script lang="ts">
	import { onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';

	// A question before something is undone, with focus on the way out. Back is the caller's.
	let {
		title,
		note,
		action,
		onconfirm,
		oncancel
	}: {
		title: string;
		note: string;
		action: string;
		onconfirm: () => void;
		oncancel: () => void;
	} = $props();

	let panel: HTMLElement | undefined = $state();

	onMount(() => panel?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true }));
</script>

<div class="tv-scrim"></div>
<div class="tv-cardmenu" data-tv-modal bind:this={panel}>
	<div class="tv-menu-title">{title}</div>
	<div class="tv-menu-note">{note}</div>
	<button class="tv-menu-row" onclick={onconfirm}>
		<span>{action}</span>
	</button>
	<button class="tv-menu-row" data-first onclick={oncancel}>
		<span>{$_('tv.cancel')}</span>
	</button>
</div>
