<script lang="ts">
	import UserRound from '@lucide/svelte/icons/user-round';
	import * as Avatar from '#lib/newui/ui/avatar/index.js';
	import { avatarInitial } from './book';

	let {
		label,
		guest = false,
		size = 'default',
		class: className
	}: {
		label: string;
		guest?: boolean;
		size?: 'default' | 'sm' | 'lg';
		class?: string;
	} = $props();
</script>

<Avatar.Root {size} class={className}>
	<Avatar.Fallback>
		{#if guest}<UserRound class="size-4" />{:else}{avatarInitial(label)}{/if}
	</Avatar.Fallback>
</Avatar.Root>
