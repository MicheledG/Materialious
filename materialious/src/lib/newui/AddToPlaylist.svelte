<script lang="ts">
	import ListPlus from '@lucide/svelte/icons/list-plus';
	import {
		addPlaylistVideo,
		ensurePersonalPlaylists,
		refreshPersonalPlaylists
	} from '#lib/api/index';
	import type { PlaylistPage } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import { invidiousAuthStore, personalPlaylistsCacheStore, rawMasterKeyStore } from '#lib/store';
	import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import LoadError from '#lib/newui/LoadError.svelte';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import { ScrollArea } from '#lib/newui/ui/scroll-area/index.js';

	let { videoIds, ondone }: { videoIds: string[]; ondone?: () => void } = $props();

	let open = $state(false);
	let working = $state('');
	let failure = $state('');

	const canManage = $derived(
		($rawMasterKeyStore && isMaterialiousAccountActive()) || ($invidiousAuthStore && !isYTBackend())
	);

	$effect(() => {
		if (open && canManage) load();
	});

	let loadFailed = $state(false);
	function load() {
		loadFailed = false;
		void ensurePersonalPlaylists().then((read) => (loadFailed = !read));
	}

	async function add({ playlistId }: PlaylistPage) {
		if (working) return;
		failure = '';
		working = playlistId;
		try {
			const now = (await refreshPersonalPlaylists()).find((list) => list.playlistId === playlistId);
			if (!now) throw new Error('Playlist gone');
			const held = new Set(now.videos.map((video) => video.videoId));
			for (const id of videoIds) if (!held.has(id)) await addPlaylistVideo(playlistId, id);
			open = false;
			ondone?.();
		} catch {
			failure = $_('newUi.saveFailed');
			load();
		}
		working = '';
	}
</script>

{#if canManage}
	<Dialog.Root bind:open>
		<Dialog.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" size="sm" disabled={videoIds.length === 0}>
					<ListPlus />
					{$_('newUi.addToPlaylist')}
				</Button>
			{/snippet}
		</Dialog.Trigger>
		<Dialog.Content class="max-w-sm">
			<Dialog.Header>
				<Dialog.Title>{$_('newUi.addToPlaylist')}</Dialog.Title>
			</Dialog.Header>
			<ScrollArea class="max-h-80">
				<div class="flex flex-col gap-1">
					{#each $personalPlaylistsCacheStore ?? [] as playlist (playlist.playlistId)}
						<Button
							variant="ghost"
							class="justify-start"
							disabled={!!working}
							onclick={() => add(playlist)}
						>
							<span class="truncate">{playlist.title}</span>
						</Button>
					{:else}
						{#if loadFailed}
							<LoadError onretry={load} />
						{:else if $personalPlaylistsCacheStore}
							<p class="text-muted-foreground text-sm">{$_('player.noPlaylists')}</p>
						{:else}
							<div class="flex justify-center py-3"><Spinner /></div>
						{/if}
					{/each}
				</div>
			</ScrollArea>
			{#if failure}<p role="alert" class="text-destructive text-sm">{failure}</p>{/if}
		</Dialog.Content>
	</Dialog.Root>
{/if}
