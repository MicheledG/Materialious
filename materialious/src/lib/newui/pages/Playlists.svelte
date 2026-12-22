<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';

	import {
		deletePersonalPlaylist,
		getPersonalPlaylists,
		postPersonalPlaylist
	} from '#lib/api/index';
	import { isMaterialiousPlaylist } from '#lib/api/backend/playlist';
	import type { PlaylistPage } from '#lib/api/model';
	import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
	import { _ } from '#lib/i18n/index';
	import { invidiousAuthStore, rawMasterKeyStore } from '#lib/store';

	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';
	import PlaylistCard from '#lib/newui/PlaylistCard.svelte';

	let { data }: { data: { playlists: PlaylistPage[] } } = $props();

	let playlists = $derived<PlaylistPage[]>(data.playlists);

	let open = $state(false);
	let provider = $state<'materialious' | 'invidious'>(
		isMaterialiousAccountActive() ? 'materialious' : 'invidious'
	);
	let privacy = $state<'public' | 'private' | 'unlisted'>('public');
	let title = $state('');
	let saving = $state(false);
	let failure = $state('');

	const materialiousAvailable = $derived(!!$rawMasterKeyStore && isMaterialiousAccountActive());
	const invidiousAvailable = $derived(!!$invidiousAuthStore && !isYTBackend());
	const privacyOptions = ['public', 'unlisted', 'private'] as const;

	const sourceOf = (playlistId: string) =>
		isMaterialiousPlaylist(playlistId) ? 'Materialious' : 'Invidious';
	const mixed = $derived(new Set(playlists.map((item) => sourceOf(item.playlistId))).size > 1);

	async function remove(playlistId: string) {
		await deletePersonalPlaylist(playlistId);
		playlists = playlists.filter((item) => item.playlistId !== playlistId);
	}

	async function create(event: Event) {
		event.preventDefault();
		if (saving) return;
		saving = true;
		failure = '';
		try {
			await postPersonalPlaylist(
				title.trim(),
				provider === 'materialious' ? 'private' : privacy,
				{},
				provider
			);
			playlists = await getPersonalPlaylists();
			title = '';
			open = false;
		} catch (error) {
			failure = error instanceof Error ? error.message : String(error);
		} finally {
			saving = false;
		}
	}
</script>

<div data-slot="playlists" class="flex flex-col gap-4 p-4">
	<div class="flex justify-end">
		<Dialog.Root bind:open>
			<Dialog.Trigger>
				{#snippet child({ props })}
					<Button {...props}><Plus />{$_('playlist.createPlaylist')}</Button>
				{/snippet}
			</Dialog.Trigger>
			<Dialog.Content class="max-w-md">
				<Dialog.Header>
					<Dialog.Title>{$_('playlist.createPlaylist')}</Dialog.Title>
				</Dialog.Header>
				<form onsubmit={create}>
					<Field.Group>
						{#if materialiousAvailable && invidiousAvailable}
							<Field.Field>
								<Field.Label for="playlist-storage">{$_('playlist.storage')}</Field.Label>
								<Select.Root type="single" bind:value={provider}>
									<Select.Trigger id="playlist-storage" class="w-full">
										{provider === 'materialious' ? 'Materialious' : 'Invidious'}
									</Select.Trigger>
									<Select.Content>
										<Select.Item value="materialious" label="Materialious" />
										<Select.Item value="invidious" label="Invidious" />
									</Select.Content>
								</Select.Root>
							</Field.Field>
						{/if}
						<Field.Field>
							<Field.Label for="playlist-title">{$_('title')}</Field.Label>
							<Input id="playlist-title" maxlength={200} required bind:value={title} />
						</Field.Field>
						{#if provider === 'materialious'}
							<p class="text-muted-foreground text-sm">{$_('playlist.encryptedPrivate')}</p>
						{:else}
							<Field.Field>
								<Field.Label for="playlist-privacy">{$_('newUi.privacy')}</Field.Label>
								<Select.Root type="single" bind:value={privacy}>
									<Select.Trigger id="playlist-privacy" class="w-full">
										{$_(`playlist.${privacy}`)}
									</Select.Trigger>
									<Select.Content>
										{#each privacyOptions as option (option)}
											<Select.Item value={option} label={$_(`playlist.${option}`)} />
										{/each}
									</Select.Content>
								</Select.Root>
							</Field.Field>
						{/if}
						{#if failure}<Field.Error>{failure}</Field.Error>{/if}
						<Field.Field orientation="horizontal" class="justify-end">
							<Button type="button" variant="outline" onclick={() => (open = false)}>
								{$_('cancel')}
							</Button>
							<Button
								type="submit"
								disabled={saving ||
									!title.trim() ||
									(provider === 'materialious' ? !materialiousAvailable : !invidiousAvailable)}
							>
								{$_('create')}
							</Button>
						</Field.Field>
					</Field.Group>
				</form>
			</Dialog.Content>
		</Dialog.Root>
	</div>

	<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
		{#each playlists as playlist (playlist.playlistId)}
			<PlaylistCard
				{playlist}
				source={mixed ? sourceOf(playlist.playlistId) : undefined}
				onDelete={() => remove(playlist.playlistId)}
			/>
		{/each}
	</div>
</div>
