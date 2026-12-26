<script lang="ts">
	import ListPlus from '@lucide/svelte/icons/list-plus';
	import Plus from '@lucide/svelte/icons/plus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { untrack } from 'svelte';
	import { mergeProps } from 'bits-ui';
	import {
		addPlaylistVideo,
		ensurePersonalPlaylists,
		refreshPersonalPlaylists,
		removePlaylistVideo
	} from '#lib/api/index';
	import { setMembership } from '#lib/listsReader';
	import type { PlaylistPage } from '#lib/api/model';
	import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
	import { _ } from '#lib/i18n/index';
	import {
		backendInUseStore,
		invidiousAuthStore,
		personalPlaylistsCacheStore,
		rawMasterKeyStore
	} from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';
	import CreatePlaylist from '../CreatePlaylist.svelte';
	import ActionTip from './ActionTip.svelte';
	import { MediaQuery } from 'svelte/reactivity';

	let { videoId }: { videoId: string } = $props();

	// The narrow page writes the label, and a button's name has to hold what it shows.
	const narrow = new MediaQuery('max-width: 47.99rem');
	let working = $state('');
	let failure = $state('');
	let creating = $state(false);

	const usingYouTube = $derived($backendInUseStore === 'yt' && isYTBackend());
	const canManage = $derived(
		($rawMasterKeyStore && isMaterialiousAccountActive()) || ($invidiousAuthStore && !usingYouTube)
	);

	let loadFailed = $state(false);
	function load() {
		loadFailed = false;
		void ensurePersonalPlaylists().then((read) => (loadFailed = !read));
	}

	$effect(() => {
		if (canManage) untrack(load);
	});

	// A change empties the cache: the lists stay on screen while they are read again.
	let known = $state.raw<PlaylistPage[] | null>(null);
	$effect(() => {
		if ($personalPlaylistsCacheStore) known = $personalPlaylistsCacheStore;
	});
	const lists = $derived($personalPlaylistsCacheStore ?? known);

	const inPlaylist = (playlist: PlaylistPage) => playlist.videos.some((v) => v.videoId === videoId);

	async function toggle(playlist: PlaylistPage) {
		if (working) return;
		failure = '';
		working = playlist.playlistId;
		try {
			// The tick pressed says what is wanted; the entries are the account's as of now.
			const wanted = !inPlaylist(playlist);
			const now = (await refreshPersonalPlaylists()).find(
				(entry) => entry.playlistId === playlist.playlistId
			);
			if (!now) throw new Error('Playlist gone');
			await setMembership(
				wanted,
				now.videos.filter((v) => v.videoId === videoId),
				() => addPlaylistVideo(now.playlistId, videoId),
				(item) => removePlaylistVideo(now.playlistId, item.indexId)
			);
			if (!(await ensurePersonalPlaylists())) {
				// The ticks on screen no longer say what is saved.
				known = null;
				loadFailed = true;
			}
		} catch {
			failure = $_('newUi.saveFailed');
		}
		working = '';
	}
</script>

{#if canManage}
	<DropdownMenu.Root onOpenChange={(open) => open && load()}>
		<ActionTip label={$_('player.addToPlaylist')}>
			{#snippet trigger({ props })}
				<DropdownMenu.Trigger>
					{#snippet child({ props: menuProps })}
						<Button
							{...mergeProps(props, menuProps)}
							variant="secondary"
							size="icon"
							class="@max-2xl:w-auto @max-2xl:gap-1.5 @max-2xl:px-3"
							aria-label={narrow.current
								? $_('newUi.settingsPage.save')
								: $_('player.addToPlaylist')}
						>
							<ListPlus />
							<span class="@2xl:hidden">{$_('newUi.settingsPage.save')}</span>
						</Button>
					{/snippet}
				</DropdownMenu.Trigger>
			{/snippet}
		</ActionTip>
		<DropdownMenu.Content align="end" class="max-h-80 w-auto min-w-48 overflow-y-auto">
			{#each lists ?? [] as playlist (playlist.playlistId)}
				<DropdownMenu.CheckboxItem
					checked={inPlaylist(playlist)}
					disabled={!!working}
					closeOnSelect={false}
					onCheckedChange={() => toggle(playlist)}
				>
					{playlist.title}
				</DropdownMenu.CheckboxItem>
			{:else}
				{#if lists}
					<DropdownMenu.Label>{$_('player.noPlaylists')}</DropdownMenu.Label>
				{:else if loadFailed}
					<DropdownMenu.Label>{$_('newUi.loadFailed')}</DropdownMenu.Label>
					<DropdownMenu.Item closeOnSelect={false} onSelect={load}>
						<RotateCcw />
						{$_('player.retry')}
					</DropdownMenu.Item>
				{:else}
					<div class="flex justify-center py-3"><Spinner /></div>
				{/if}
			{/each}
			<DropdownMenu.Separator />
			<DropdownMenu.Item onSelect={() => (creating = true)}>
				<Plus />
				{$_('playlist.createPlaylist')}
			</DropdownMenu.Item>
			{#if failure}<DropdownMenu.Label class="text-destructive">{failure}</DropdownMenu.Label>{/if}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
	<CreatePlaylist bind:open={creating} oncreated={(id) => addPlaylistVideo(id, videoId)} />
{/if}
