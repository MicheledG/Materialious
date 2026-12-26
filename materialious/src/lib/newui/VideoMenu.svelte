<script lang="ts">
	import Clock from '@lucide/svelte/icons/clock';
	import Ban from '@lucide/svelte/icons/ban';
	import CircleHelp from '@lucide/svelte/icons/circle-help';
	import ThumbsDown from '@lucide/svelte/icons/thumbs-down';
	import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
	import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';
	import Plus from '@lucide/svelte/icons/plus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Link from '@lucide/svelte/icons/link';
	import ListEnd from '@lucide/svelte/icons/list-end';
	import ListPlus from '@lucide/svelte/icons/list-plus';
	import CircleUser from '@lucide/svelte/icons/circle-user';
	import Tv from '@lucide/svelte/icons/tv';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import { resolve } from '$app/paths';
	import {
		addPlaylistVideo,
		ensurePersonalPlaylists,
		refreshPersonalPlaylists
	} from '#lib/api/index';
	import type { PlaylistPage } from '#lib/api/model';
	import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
	import { addToast } from '#lib/components/Toast.svelte';
	import { shareURL } from '#lib/download';
	import { _ } from '#lib/i18n/index';
	import { playOnTv, remoteSession, sendRemoteCommand } from '#lib/remote/controller';
	import {
		addVideoToQueue,
		invidiousAuthStore,
		personalPlaylistsCacheStore,
		rawMasterKeyStore
	} from '#lib/store';
	import { saveToWatchLater } from '#lib/watchLater';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import type { HomeCardActions } from '#lib/feed/homeCard';
	import CreatePlaylist from '#lib/newui/CreatePlaylist.svelte';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';

	let {
		videoId,
		authorId,
		author,
		title,
		home,
		onremove,
		class: className
	}: {
		videoId: string;
		authorId?: string;
		author?: string;
		title: string;
		/** Home only: the recommendation actions. */
		home?: { video: ThumbnailVideo; actions: HomeCardActions };
		/** Takes the video out of the list it is shown in (history, a playlist of the viewer's). */
		onremove?: () => void | Promise<void>;
		class?: string;
	} = $props();

	let creating = $state(false);
	const canManage = $derived(
		($rawMasterKeyStore && isMaterialiousAccountActive()) || ($invidiousAuthStore && !isYTBackend())
	);

	function queue() {
		addVideoToQueue({ videoId, title, author: author ?? '' });
		addToast({ data: { text: $_('tv.queued'), icon: 'queue' } });
	}

	async function playNowOnTv() {
		const receiver = $remoteSession.receiver;
		if (!receiver) return;
		if (await playOnTv(videoId))
			addToast({ data: { text: $_('remote.sentTo', { name: receiver.name }), icon: 'cast' } });
	}

	async function queueOnTv() {
		const receiver = $remoteSession.receiver;
		if (!receiver) return;
		if (
			await sendRemoteCommand({ type: 'queueAdd', item: { videoId, title: title.slice(0, 200) } })
		)
			addToast({ data: { text: $_('remote.queued', { name: receiver.name }), icon: 'cast' } });
	}

	async function later() {
		try {
			const list = await saveToWatchLater(videoId);
			if (list)
				addToast({
					data: { text: $_('watchLater.saved', { name: list.title }), icon: 'done' }
				});
		} catch {
			addToast({ data: { text: $_('newUi.saveFailed'), icon: 'error' } });
		}
	}

	async function save(playlist: PlaylistPage) {
		try {
			await refreshPersonalPlaylists();
			await addPlaylistVideo(playlist.playlistId, videoId);
			addToast({
				data: { text: $_('watchLater.saved', { name: playlist.title }), icon: 'done' }
			});
		} catch {
			addToast({ data: { text: $_('newUi.saveFailed'), icon: 'error' } });
		}
	}

	let loadFailed = $state(false);
	function load() {
		loadFailed = false;
		void ensurePersonalPlaylists().then((read) => (loadFailed = !read));
	}
</script>

<DropdownMenu.Root onOpenChange={(open) => open && canManage && load()}>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="ghost"
				size="icon-sm"
				class={className}
				aria-label={`${$_('newUi.more')}: ${title}`}
			>
				<EllipsisVertical />
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="min-w-64">
		{#if canManage}
			<DropdownMenu.Item onSelect={later}>
				<Clock />
				{$_('watchLater.title')}
			</DropdownMenu.Item>
			<DropdownMenu.Sub>
				<DropdownMenu.SubTrigger><ListPlus />{$_('newUi.addToPlaylist')}</DropdownMenu.SubTrigger>
				<DropdownMenu.SubContent class="max-h-72 overflow-y-auto">
					{#each $personalPlaylistsCacheStore ?? [] as playlist (playlist.playlistId)}
						<DropdownMenu.Item onSelect={() => save(playlist)}>
							<span class="truncate">{playlist.title}</span>
						</DropdownMenu.Item>
					{:else}
						{#if loadFailed}
							<DropdownMenu.Label>{$_('newUi.loadFailed')}</DropdownMenu.Label>
							<DropdownMenu.Item closeOnSelect={false} onSelect={load}>
								<RotateCcw />
								{$_('player.retry')}
							</DropdownMenu.Item>
						{:else if !$personalPlaylistsCacheStore}
							<div class="flex justify-center py-3"><Spinner /></div>
						{/if}
					{/each}
					<DropdownMenu.Separator />
					<DropdownMenu.Item onSelect={() => (creating = true)}>
						<Plus />
						{$_('playlist.createPlaylist')}
					</DropdownMenu.Item>
				</DropdownMenu.SubContent>
			</DropdownMenu.Sub>
		{/if}
		<DropdownMenu.Item onSelect={queue}><ListEnd />{$_('queue.add')}</DropdownMenu.Item>
		{#if $remoteSession.receiver}
			<DropdownMenu.Item onSelect={playNowOnTv}><Tv />{$_('remote.playOnTv')}</DropdownMenu.Item>
			<DropdownMenu.Item onSelect={queueOnTv}><Tv />{$_('remote.addToQueue')}</DropdownMenu.Item>
		{/if}
		<DropdownMenu.Item
			onSelect={() => shareURL(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`)}
		>
			<Link />
			{$_('player.share.copyXLink', { linkType: 'YouTube' })}
		</DropdownMenu.Item>
		{#if onremove}
			<DropdownMenu.Item onSelect={() => void onremove()}>
				<Trash2 />
				{$_('newUi.remove')}
			</DropdownMenu.Item>
		{/if}
		{#if home}
			<DropdownMenu.Item onSelect={() => home.actions.why(home.video)}>
				<CircleHelp />
				{$_('newUi.home.why')}
			</DropdownMenu.Item>
			<DropdownMenu.Item onSelect={() => home.actions.notInterested(home.video)}>
				<EyeOff />
				{$_('newUi.home.notInterested')}
			</DropdownMenu.Item>
			{#if authorId}
				<DropdownMenu.Item onSelect={() => home.actions.dontRecommendChannel(home.video)}>
					<Ban />
					{$_('newUi.home.dontRecommendChannel')}
				</DropdownMenu.Item>
				<DropdownMenu.Item onSelect={() => home.actions.showMore(home.video)}>
					<ThumbsUp />
					{$_('newUi.home.showMore')}
				</DropdownMenu.Item>
				<DropdownMenu.Item onSelect={() => home.actions.showLess(home.video)}>
					<ThumbsDown />
					{$_('newUi.home.showLess')}
				</DropdownMenu.Item>
			{/if}
		{/if}
		{#if authorId}
			<DropdownMenu.Item>
				{#snippet child({ props })}
					<a {...props} href={resolve('/(app)/channel/[slug]', { slug: authorId })}>
						<CircleUser />
						{$_('newUi.openChannel')}
					</a>
				{/snippet}
			</DropdownMenu.Item>
		{/if}
	</DropdownMenu.Content>
</DropdownMenu.Root>
{#if creating}
	<CreatePlaylist bind:open={creating} oncreated={(id) => addPlaylistVideo(id, videoId)} />
{/if}
