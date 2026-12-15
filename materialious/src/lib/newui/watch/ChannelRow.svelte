<script lang="ts">
	import Star from '@lucide/svelte/icons/star';
	import { onMount } from 'svelte';
	import { amSubscribed, deleteUnsubscribe, postSubscribe } from '#lib/api/index';
	import type { Image } from '#lib/api/model';
	import { isYTBackend } from '#lib/backend';
	import { addToast } from '#lib/components/Toast.svelte';
	import { localDb } from '#lib/dexie';
	import { _ } from '#lib/i18n/index';
	import { resolveChannelPath } from '#lib/paths';
	import { invidiousAuthStore } from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import ChannelAvatar from '../ChannelAvatar.svelte';
	import ActionTip from './ActionTip.svelte';

	let {
		channel
	}: {
		channel: { authorId: string; subCountText: string; authorThumbnails: Image[]; author: string };
	} = $props();

	let subscribed = $state(false);
	let favourited = $state(false);

	const favouriteItem = localDb.favouriteChannels.filter((item) => {
		return item.channelId === channel.authorId;
	});

	onMount(async () => {
		amSubscribed(channel.authorId).then((value) => (subscribed = value));
		favourited = (await favouriteItem.count()) > 0;
	});

	function toggleSubscribed() {
		if (subscribed) {
			deleteUnsubscribe(channel.authorId).catch(() => {
				subscribed = true;
				addToast({ data: { text: $_('unsubscribeFailed'), icon: 'error' } });
			});
		} else {
			postSubscribe(channel.authorId).catch(() => {
				subscribed = false;
				addToast({ data: { text: $_('subscribeFailed'), icon: 'error' } });
			});
		}
		subscribed = !subscribed;
	}

	async function toggleFavourited() {
		if (favourited) {
			await favouriteItem.delete();
			favourited = false;
		} else {
			await localDb.favouriteChannels.add({ channelId: channel.authorId, created: new Date() });
			favourited = true;
		}
	}

	const canSubscribe = $derived($invidiousAuthStore || isYTBackend());
</script>

<div class="flex min-w-0 flex-wrap items-center gap-3">
	<a
		href={resolveChannelPath(channel.authorId)}
		class="pointer-coarse:min-h-11 flex min-w-0 flex-1 basis-32 items-center gap-3"
	>
		<ChannelAvatar label={channel.author} thumbnails={channel.authorThumbnails} size="lg" />
		<div class="flex min-w-0 flex-col">
			<span class="truncate text-sm font-medium">{channel.author}</span>
			{#if channel.subCountText}
				<span class="text-muted-foreground truncate text-xs">{channel.subCountText}</span>
			{/if}
		</div>
	</a>
	{#if canSubscribe}
		<Button
			variant={subscribed ? 'secondary' : 'default'}
			class="shrink-0"
			onclick={toggleSubscribed}
		>
			{subscribed ? $_('unsubscribe') : $_('subscribe')}
		</Button>
		{#if subscribed && window.indexedDB}
			{@const label = favourited ? $_('unfavouriteChannel') : $_('favouriteChannel')}
			<ActionTip {label}>
				{#snippet trigger({ props })}
					<Button
						{...props}
						variant={favourited ? 'default' : 'secondary'}
						size="icon"
						class="shrink-0"
						aria-label={label}
						onclick={toggleFavourited}
					>
						<Star />
					</Button>
				{/snippet}
			</ActionTip>
		{/if}
	{:else}
		<Button variant="secondary" disabled>{$_('subscribe')}</Button>
	{/if}
</div>
