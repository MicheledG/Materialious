<script lang="ts">
	import { avatarHue, avatarInitial } from '#lib/newui/book';
	import Icon from './Icon.svelte';

	let {
		label,
		size = 72,
		guest = false,
		add = false,
		all = false,
		lock = false
	}: { label: string; size?: number; guest?: boolean; add?: boolean; all?: boolean; lock?: boolean } = $props();

	const background = $derived(
		guest
			? '#4a4a4a'
			: add || all
				? '#2f2f2f'
				: `hsl(${avatarHue(label)}, 42%, 38%)`
	);
</script>

<span
	class="tv-avatar"
	style="width:{size}px;height:{size}px;background:{background};font-size:{Math.round(size * 0.5)}px;line-height:{size}px"
>
	{#if guest}
		<Icon name="person" size={Math.round(size * 0.6)} />
	{:else if all}
		<Icon name="channels" size={Math.round(size * 0.6)} />
	{:else if add}
		<Icon name="add" size={Math.round(size * 0.6)} />
	{:else}
		{avatarInitial(label)}
	{/if}
	{#if lock}
		<span class="tv-avatar-lock" style="width:{size * 0.32}px;height:{size * 0.32}px">
			<Icon name="lock" size={Math.round(size * 0.2)} />
		</span>
	{/if}
</span>
