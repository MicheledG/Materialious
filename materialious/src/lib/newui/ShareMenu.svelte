<script lang="ts">
	import Share2 from '@lucide/svelte/icons/share-2';
	import { Capacitor } from '@capacitor/core';
	import { shareURL } from '#lib/download';
	import { _ } from '#lib/i18n/index';
	import { invidiousInstanceStore } from '#lib/store';
	import { youtubeFirst } from '#lib/shareLinks';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';

	type ShareLink = {
		type: 'invidious' | 'youtube' | 'materialious' | 'invidious redirect';
		path: string;
		param?: { key: string; value: () => string | number };
	};

	let {
		shares,
		includePromptText,
		iconOnly = false
	}: { shares: ShareLink[]; includePromptText?: string; iconOnly?: boolean } = $props();

	const base = $derived({
		invidious: $invidiousInstanceStore,
		youtube: 'https://www.youtube.com',
		materialious: !Capacitor.isNativePlatform() ? location.origin : undefined,
		'invidious redirect': 'https://redirect.invidious.io'
	});
	const labels = {
		materialious: 'Materialious',
		invidious: 'Invidious',
		'invidious redirect': 'Invidious redirect',
		youtube: 'YouTube'
	};

	let withTime = $state(false);

	async function share(link: ShareLink) {
		const url = new URL(`${base[link.type]}${link.path}`);
		if (link.param && withTime)
			url.searchParams.append(link.param.key, link.param.value().toString());
		await shareURL(url.toString());
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="secondary"
				size={iconOnly ? 'icon' : 'default'}
				aria-label={$_('newUi.share')}
			>
				<Share2 />
				{#if !iconOnly}{$_('newUi.share')}{/if}
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end">
		{#if includePromptText}
			<DropdownMenu.CheckboxItem bind:checked={withTime}
				>{includePromptText}</DropdownMenu.CheckboxItem
			>
			<DropdownMenu.Separator />
		{/if}
		{#each youtubeFirst(shares).filter((link) => base[link.type] !== undefined) as link (link.type)}
			<DropdownMenu.Item onSelect={() => share(link)}>{labels[link.type]}</DropdownMenu.Item>
		{/each}
	</DropdownMenu.Content>
</DropdownMenu.Root>
