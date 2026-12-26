<script lang="ts">
	import { ensurePersonalPlaylists, postPersonalPlaylist } from '#lib/api/index';
	import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
	import { _ } from '#lib/i18n/index';
	import { invidiousAuthStore, rawMasterKeyStore } from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';

	let {
		open = $bindable(false),
		oncreated
	}: {
		open?: boolean;
		/** The playlist exists; what fails here is shown in the dialog. */
		oncreated?: (playlistId: string) => void | Promise<void>;
	} = $props();

	let provider = $state<'materialious' | 'invidious'>(
		isMaterialiousAccountActive() ? 'materialious' : 'invidious'
	);
	let privacy = $state<'public' | 'private' | 'unlisted'>('private');
	let title = $state('');
	let saving = $state(false);
	let failure = $state('');

	const materialiousAvailable = $derived(!!$rawMasterKeyStore && isMaterialiousAccountActive());
	const invidiousAvailable = $derived(!!$invidiousAuthStore && !isYTBackend());
	const privacyOptions = ['public', 'unlisted', 'private'] as const;

	// A list that was made but could not take its video is not made again on the next press.
	let made: { id: string; as: string } | undefined;
	$effect(() => {
		if (!open) made = undefined;
	});
	async function create(event: Event) {
		event.preventDefault();
		if (saving) return;
		saving = true;
		failure = '';
		try {
			const as = [provider, privacy, title.trim()].join(':');
			if (made?.as !== as)
				made = {
					as,
					id: await postPersonalPlaylist(
						title.trim(),
						provider === 'materialious' ? 'private' : privacy,
						{},
						provider
					)
				};
			await oncreated?.(made.id);
			void ensurePersonalPlaylists();
			title = '';
			open = false;
		} catch {
			failure = $_('newUi.saveFailed');
		} finally {
			saving = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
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
