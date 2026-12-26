<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { deleteUnsubscribe, postSubscribe } from '#lib/api/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import type { FeedItems } from '#lib/feed';
	import { _ } from '#lib/i18n/index';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { priorityOf, type Priority } from '#lib/feed/engine/profile';
	import { prioritise } from '#lib/feed/feedActions';
	import { feedProfileStore } from '#lib/feed/profileStore';
	import * as Select from '#lib/newui/ui/select/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import ChannelAvatar from './ChannelAvatar.svelte';
	import { channelsWithNewVideos } from './feedFilter';
	import LoadError from './LoadError.svelte';
	import { subscriptionsOrder } from '#lib/stores/interface';
	import { uploadsSeen } from './uploadsSeen';
	import {
		loadSubscribedChannels,
		orderedChannels,
		subscribedChannels,
		subscribedStatus
	} from './channels';
	import {
		channelOrders,
		filterChannels,
		type ChannelLine,
		type ChannelOrder
	} from './subscriptionChannels';

	let { videos }: { videos: FeedItems } = $props();

	// A guest of the YouTube backend gets here without the shell having asked.
	onMount(() => void loadSubscribedChannels());

	let query = $state('');
	let adding = $state(false);
	let addQuery = $state('');

	const fresh = $derived(
		channelsWithNewVideos(videos as never[], Math.floor(Date.now() / 1000), $uploadsSeen)
	);

	const priorities: Priority[] = ['more', 'normal', 'less', 'never'];

	const orderLabel = (value: ChannelOrder) =>
		$_(
			value === 'relevant'
				? 'newUi.subs.sortRelevant'
				: value === 'new'
					? 'newUi.subs.sortRecent'
					: 'newUi.subs.sortName'
		);

	const shown = $derived(filterChannels($orderedChannels, query));

	function put(channel: ChannelLine) {
		subscribedChannels.update((list) =>
			list.some((item) => item.authorId === channel.authorId) ? list : [...list, channel]
		);
	}

	function drop(channel: ChannelLine) {
		subscribedChannels.update((list) => list.filter((item) => item.authorId !== channel.authorId));
	}

	// A change shows at once and is put back if the server refuses it.
	async function restore(channel: ChannelLine) {
		put(channel);
		try {
			await postSubscribe(channel.authorId, channel.author);
		} catch {
			drop(channel);
			addToast({ data: { text: $_('subscribeFailed'), icon: 'error' } });
		}
	}

	async function unsubscribe(channel: ChannelLine) {
		drop(channel);
		try {
			await deleteUnsubscribe(channel.authorId);
		} catch {
			put(channel);
			addToast({ data: { text: $_('unsubscribeFailed'), icon: 'error' } });
			return;
		}
		addToast({
			data: {
				text: $_('newUi.subs.unsubscribedFrom', { name: channel.author }),
				action: { text: $_('newUi.home.undo'), action: () => void restore(channel) }
			}
		});
	}

	function openSearch(event: Event) {
		event.preventDefault();
		const text = addQuery.trim();
		if (!text) return;
		adding = false;
		void goto(
			`${resolve('/(app)/search/[searchQuery]', { searchQuery: encodeURIComponent(text) })}?type=channel`
		);
	}
</script>

<div data-slot="subscription-channels" class="mx-auto flex w-full max-w-3xl flex-col gap-2">
	<div class="flex flex-wrap items-center gap-2">
		<div class="relative min-w-40 flex-1">
			<Search
				class="text-muted-foreground pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2"
			/>
			<Input
				type="search"
				class="ps-8"
				placeholder={$_('newUi.subs.searchChannels')}
				aria-label={$_('newUi.subs.searchChannels')}
				bind:value={query}
			/>
		</div>
		<Select.Root
			type="single"
			value={$subscriptionsOrder}
			onValueChange={(next) => next && subscriptionsOrder.set(next as ChannelOrder)}
		>
			<Select.Trigger class="w-auto" aria-label={$_('newUi.subs.sort')}>
				{orderLabel($subscriptionsOrder)}
			</Select.Trigger>
			<Select.Content>
				{#each channelOrders as option (option)}
					<Select.Item value={option} label={orderLabel(option)}>{orderLabel(option)}</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
	</div>

	<Button variant="ghost" class="justify-start self-start" onclick={() => (adding = true)}>
		<Plus />
		{$_('newUi.subs.addChannel')}
	</Button>

	{#if $subscribedChannels.length === 0 && $subscribedStatus === 'failed'}
		<LoadError onretry={() => void loadSubscribedChannels(true)} />
	{:else if $subscribedChannels.length === 0 && $subscribedStatus === 'loading'}
		<div class="flex justify-center py-8"><Spinner /></div>
	{:else if $subscribedChannels.length === 0}
		<p class="text-muted-foreground text-sm">{$_('newUi.subs.empty')}</p>
	{:else if shown.length === 0}
		<p class="text-muted-foreground text-sm">{$_('newUi.subs.noMatch')}</p>
	{:else}
		<ul class="flex flex-col">
			{#each shown as channel (channel.authorId)}
				<li class="flex min-h-14 flex-wrap items-center justify-end gap-x-3 py-1">
					<a
						class="focus-visible:ring-ring/50 flex min-h-11 min-w-40 flex-1 items-center gap-3 rounded-md focus-visible:ring-[3px] focus-visible:outline-none"
						href={resolve('/(app)/channel/[slug]', { slug: channel.authorId })}
					>
						<span class="relative shrink-0">
							<ChannelAvatar label={channel.author} channelId={channel.authorId} />
							{#if fresh.has(channel.authorId)}
								<span
									class="bg-primary ring-background absolute end-0 top-0 size-2.5 rounded-full ring-2"
									role="img"
									aria-label={$_('newUi.subs.newUploads')}
								></span>
							{/if}
						</span>
						<span class="flex min-w-0 flex-col">
							<span class="truncate text-sm font-medium">{channel.author}</span>
							{#if priorityOf($feedProfileStore, channel.authorId) !== 'normal'}
								<span class="text-muted-foreground truncate text-xs">
									{$_(`newUi.priority.${priorityOf($feedProfileStore, channel.authorId)}`)}
								</span>
							{/if}
						</span>
					</a>
					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="ghost"
									size="icon"
									aria-label={`${$_('newUi.priority.title')}: ${channel.author}`}
								>
									<SlidersHorizontal />
								</Button>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end">
							<DropdownMenu.RadioGroup
								value={priorityOf($feedProfileStore, channel.authorId)}
								onValueChange={(next) => prioritise(channel.authorId, next as Priority)}
							>
								{#each priorities as option (option)}
									<DropdownMenu.RadioItem value={option}>
										{$_(`newUi.priority.${option}`)}
									</DropdownMenu.RadioItem>
								{/each}
							</DropdownMenu.RadioGroup>
						</DropdownMenu.Content>
					</DropdownMenu.Root>
					<Button variant="secondary" onclick={() => void unsubscribe(channel)}>
						{$_('tv.subscribed')}
					</Button>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<Dialog.Root bind:open={adding}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{$_('newUi.subs.addChannel')}</Dialog.Title>
		</Dialog.Header>
		<form class="flex gap-2" onsubmit={openSearch}>
			<Input
				type="search"
				class="min-w-0 flex-1"
				aria-label={$_('newUi.subs.channelName')}
				placeholder={$_('newUi.subs.channelName')}
				bind:value={addQuery}
			/>
			<Button type="submit">{$_('newUi.subs.search')}</Button>
		</form>
	</Dialog.Content>
</Dialog.Root>
