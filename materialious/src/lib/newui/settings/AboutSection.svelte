<script lang="ts">
	import { onMount } from 'svelte';
	import Code from '@lucide/svelte/icons/code';
	import Heart from '@lucide/svelte/icons/heart';
	import { _ } from '#lib/i18n/index';
	import { forkBuildLine } from '#lib/forkBuild';
	import * as Avatar from '#lib/newui/ui/avatar/index.js';
	import * as Item from '#lib/newui/ui/item/index.js';

	const forkBuildLineValue = forkBuildLine(import.meta.env.FORK_BUILD);

	let ghContributors: { login: string; avatar_url: string; type: 'Bot' | 'User' }[] = $state([]);
	onMount(() => {
		fetch('/localApi/ghContributors.json', {
			priority: 'low'
		})
			.then(async (resp) => {
				if (!resp.ok) {
					return;
				}

				ghContributors = await resp.json();
			})
			// The Tizen build runs from file://, where this file cannot be read.
			.catch(() => {});
	});

	const links = $derived([
		{ href: 'https://github.com/sponsors/WardPearce', label: $_('donate'), icon: Heart },
		{ href: 'https://github.com/Materialious/Materialious', label: 'GitHub', icon: Code }
	]);
</script>

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Item.Group class="gap-2">
		{#each links as link (link.href)}
			<Item.Root variant="outline" size="sm">
				{#snippet child({ props })}
					<a {...props} href={link.href} target="_blank" referrerpolicy="no-referrer">
						<Item.Media variant="icon"><link.icon /></Item.Media>
						<Item.Content><Item.Title>{link.label}</Item.Title></Item.Content>
					</a>
				{/snippet}
			</Item.Root>
		{/each}
		<Item.Root variant="outline" size="sm">
			<Item.Content><Item.Title>{$_('version')}</Item.Title></Item.Content>
			<Item.Actions>{import.meta.env.APP_VERSION}</Item.Actions>
		</Item.Root>
		{#if forkBuildLineValue}
			<Item.Root variant="outline" size="sm">
				<Item.Content><Item.Title>{forkBuildLineValue}</Item.Title></Item.Content>
			</Item.Root>
		{/if}
	</Item.Group>

	{#if ghContributors.some((contributor) => contributor.type === 'User')}
		<section class="flex flex-col gap-3">
			<h2 class="text-base font-semibold">{$_('contributors')}</h2>
			<div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
				{#each ghContributors as contributor (contributor.login)}
					{#if contributor.type === 'User'}
						<Item.Root variant="outline" size="sm">
							<Item.Media>
								<Avatar.Root>
									<Avatar.Image src={contributor.avatar_url} alt={contributor.login} />
									<Avatar.Fallback>{contributor.login.slice(0, 1).toUpperCase()}</Avatar.Fallback>
								</Avatar.Root>
							</Item.Media>
							<Item.Content><Item.Title>{contributor.login}</Item.Title></Item.Content>
						</Item.Root>
					{/if}
				{/each}
			</div>
		</section>
	{/if}
</div>
