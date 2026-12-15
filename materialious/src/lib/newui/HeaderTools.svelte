<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import ListMusic from '@lucide/svelte/icons/list-music';
	import Tv from '@lucide/svelte/icons/tv';
	import Users from '@lucide/svelte/icons/users';
	import { _ } from '#lib/i18n/index';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Tooltip from '#lib/newui/ui/tooltip/index.js';
	import { countLabel, type ShellTools } from './tools';

	let { tools }: { tools: ShellTools } = $props();
</script>

{#snippet tool(label: string, onclick: () => void, count: number | undefined, icon: typeof Bell)}
	<Tooltip.Root>
		<Tooltip.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					variant="ghost"
					size="icon"
					class="relative"
					aria-label={count ? `${label} ${countLabel(count)}` : label}
					{onclick}
				>
					{@const Icon = icon}
					<Icon />
					{#if count}
						<Badge class="absolute -top-1 -right-1 h-4 min-w-4 justify-center px-1">
							{countLabel(count)}
						</Badge>
					{/if}
				</Button>
			{/snippet}
		</Tooltip.Trigger>
		<Tooltip.Content>{label}</Tooltip.Content>
	</Tooltip.Root>
{/snippet}

<div data-slot="header-tools" class="flex items-center gap-1">
	{@render tool($_('queue.header'), tools.onQueue, tools.queueCount, ListMusic)}
	{#if tools.remote}
		{@render tool($_('remote.header'), tools.remote.onOpen, undefined, Tv)}
	{/if}
	{#if tools.watchParty}
		{@render tool($_('watchParty.header'), tools.watchParty.onOpen, undefined, Users)}
	{/if}
	{#if tools.notifications}
		{@render tool(
			$_('layout.notifications'),
			tools.notifications.onOpen,
			tools.notifications.count,
			Bell
		)}
	{/if}
</div>
