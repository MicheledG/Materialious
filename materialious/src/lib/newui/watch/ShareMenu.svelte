<script lang="ts">
	import Share2 from '@lucide/svelte/icons/share-2';
	import { mergeProps } from 'bits-ui';
	import { Capacitor } from '@capacitor/core';
	import { shareURL } from '#lib/download';
	import { _ } from '#lib/i18n/index';
	import { sentenceCase } from '#lib/letterCasing';
	import { invidiousInstanceStore } from '#lib/store';
	import { youtubeFirst } from '#lib/shareLinks';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';
	import ActionTip from './ActionTip.svelte';

	type ShareLink = {
		type: 'invidious' | 'youtube' | 'materialious' | 'invidious redirect';
		path: string;
		param?: { key: string; value: () => string | number };
	};

	let {
		shares,
		withTimestamp = false,
		size = 'icon',
		labelled = false
	}: {
		shares: ShareLink[];
		withTimestamp?: boolean;
		size?: 'icon' | 'icon-sm';
		labelled?: boolean;
	} = $props();

	const shareBase = $derived({
		invidious: $invidiousInstanceStore,
		youtube: 'https://www.youtube.com',
		materialious: !Capacitor.isNativePlatform() ? location.origin : undefined,
		'invidious redirect': 'https://redirect.invidious.io'
	});

	let includeTimestamp = $state(false);

	async function copy(share: ShareLink) {
		const url = new URL(`${shareBase[share.type]}${share.path}`);
		if (share.param && includeTimestamp) {
			url.searchParams.append(share.param.key, share.param.value().toString());
		}
		await shareURL(url.toString());
	}
</script>

<DropdownMenu.Root>
	<ActionTip label={$_('player.share.title')}>
		{#snippet trigger({ props })}
			<DropdownMenu.Trigger>
				{#snippet child({ props: menuProps })}
					<Button
						{...mergeProps(props, menuProps)}
						variant="secondary"
						{size}
						class={labelled ? '@max-2xl:w-auto @max-2xl:gap-1.5 @max-2xl:px-3' : ''}
						aria-label={$_('player.share.title')}
					>
						<Share2 />
						{#if labelled}<span class="@2xl:hidden">{$_('newUi.share')}</span>{/if}
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
		{/snippet}
	</ActionTip>
	<DropdownMenu.Content align="end" class="w-auto min-w-48">
		{#if withTimestamp}
			<DropdownMenu.CheckboxItem bind:checked={includeTimestamp}>
				{$_('player.share.includeTimestamp')}
			</DropdownMenu.CheckboxItem>
			<DropdownMenu.Separator />
		{/if}
		{#each youtubeFirst(shares) as share (share)}
			{#if shareBase[share.type]}
				<DropdownMenu.Item onclick={() => copy(share)}>
					{$_('player.share.copyXLink', { linkType: sentenceCase(share.type) })}
				</DropdownMenu.Item>
			{/if}
		{/each}
	</DropdownMenu.Content>
</DropdownMenu.Root>
