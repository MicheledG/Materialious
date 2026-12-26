<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';

	import { deletePersonalPlaylist, getPersonalPlaylists } from '#lib/api/index';
	import { isMaterialiousPlaylist } from '#lib/api/backend/playlist';
	import type { PlaylistPage } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import * as AlertDialog from '#lib/newui/ui/alert-dialog/index.js';

	import { Button } from '#lib/newui/ui/button/index.js';
	import CreatePlaylist from '#lib/newui/CreatePlaylist.svelte';
	import PlaylistCard from '#lib/newui/PlaylistCard.svelte';
	import { findLiked } from '#lib/likedList';
	import { findWatchLater } from '#lib/watchLaterList';

	let { data }: { data: { playlists: PlaylistPage[] } } = $props();

	let playlists = $derived<PlaylistPage[]>(data.playlists);

	let open = $state(false);

	const sourceOf = (playlistId: string) =>
		isMaterialiousPlaylist(playlistId) ? 'Materialious' : 'Invidious';
	const mixed = $derived(new Set(playlists.map((item) => sourceOf(item.playlistId))).size > 1);

	// The account's own two lists are not thrown away with all they hold.
	const kept = $derived([findWatchLater(playlists), findLiked(playlists)]);

	let confirming = $state<PlaylistPage | null>(null);

	async function remove() {
		const playlistId = confirming?.playlistId;
		confirming = null;
		if (!playlistId) return;
		try {
			await deletePersonalPlaylist(playlistId);
			playlists = playlists.filter((item) => item.playlistId !== playlistId);
		} catch {
			addToast({ data: { text: $_('newUi.deleteFailed'), icon: 'error' } });
		}
	}
</script>

<div data-slot="playlists" class="flex flex-col gap-4 p-4">
	<div class="flex justify-end">
		<Button onclick={() => (open = true)}><Plus />{$_('playlist.createPlaylist')}</Button>
		<CreatePlaylist
			bind:open
			oncreated={async () => void (playlists = await getPersonalPlaylists())}
		/>
	</div>

	<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
		{#each playlists as playlist (playlist.playlistId)}
			<PlaylistCard
				{playlist}
				source={mixed ? sourceOf(playlist.playlistId) : undefined}
				onDelete={kept.includes(playlist) ? undefined : () => (confirming = playlist)}
			/>
		{/each}
	</div>
</div>

<AlertDialog.Root
	open={!!confirming}
	onOpenChange={(open) => {
		if (!open) confirming = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>
				{$_('newUi.deletePlaylistConfirm', { title: confirming?.title ?? '' })}
			</AlertDialog.Title>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{$_('cancel')}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={() => void remove()}>
				{$_('newUi.delete')}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
