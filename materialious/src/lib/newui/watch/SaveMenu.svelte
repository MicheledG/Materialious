<script lang="ts">
	import ListPlus from '@lucide/svelte/icons/list-plus';
	import Plus from '@lucide/svelte/icons/plus';
	import { mergeProps } from 'bits-ui';
	import {
		addPlaylistVideo,
		ensurePersonalPlaylists,
		getPersonalPlaylists,
		removePlaylistVideo
	} from '#lib/api/index';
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

	$effect(() => {
		if (canManage) void ensurePersonalPlaylists();
	});

	const inPlaylist = (playlist: PlaylistPage) => playlist.videos.some((v) => v.videoId === videoId);

	async function toggle(playlist: PlaylistPage) {
		if (working) return;
		failure = '';
		working = playlist.playlistId;
		try {
			const existing = playlist.videos.filter((v) => v.videoId === videoId);
			if (existing.length > 0) {
				for (const item of existing) await removePlaylistVideo(playlist.playlistId, item.indexId);
			} else {
				await addPlaylistVideo(playlist.playlistId, videoId);
			}
			personalPlaylistsCacheStore.set(await getPersonalPlaylists());
		} catch (error) {
			failure = error instanceof Error ? error.message : String(error);
		}
		working = '';
	}
</script>

{#if canManage}
	<DropdownMenu.Root>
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
			{#each $personalPlaylistsCacheStore ?? [] as playlist (playlist.playlistId)}
				<DropdownMenu.CheckboxItem
					checked={inPlaylist(playlist)}
					disabled={!!working}
					closeOnSelect={false}
					onCheckedChange={() => toggle(playlist)}
				>
					{playlist.title}
				</DropdownMenu.CheckboxItem>
			{:else}
				<DropdownMenu.Label>{$_('player.noPlaylists')}</DropdownMenu.Label>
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
