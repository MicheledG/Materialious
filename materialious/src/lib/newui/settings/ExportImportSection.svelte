<script lang="ts">
	import { onDestroy } from 'svelte';
	import { get, type Readable } from 'svelte/store';
	import { Clipboard } from '@capacitor/clipboard';
	import ClipboardCopy from '@lucide/svelte/icons/clipboard-copy';
	import CloudDownload from '@lucide/svelte/icons/cloud-download';
	import CloudUpload from '@lucide/svelte/icons/cloud-upload';
	import FileDown from '@lucide/svelte/icons/file-down';
	import FileUp from '@lucide/svelte/icons/file-up';
	import Info from '@lucide/svelte/icons/info';
	import { _ } from '#lib/i18n/index';
	import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
	import { addToast, toaster } from '#lib/components/Toast.svelte';
	import {
		addPlaylistVideo,
		getSubscriptions,
		invalidatePersonalPlaylists,
		postPersonalPlaylist
	} from '#lib/api';
	import {
		exportSubscriptionsAsFile,
		importSubscriptions,
		importSubscriptionsFromFile
	} from '#lib/importExport';
	import { postSubscribeInvidious } from '#lib/api/invidious/subscribe';
	import { getSubscriptionsInvidious } from '#lib/api/invidious/feed';
	import { getPersonalPlaylistsBackend, getPlaylistBackend } from '#lib/api/backend/playlist';
	import { getPersonalPlaylistsInvidious, getPlaylistInvidious } from '#lib/api/invidious/playlist';
	import type { PlaylistPage } from '#lib/api/model';
	import { importPlaylists, parsePlaylistFile, type ImportedPlaylist } from '#lib/playlistImport';
	import { playlistToYouTubeCsv, playlistExportFilename } from '#lib/playlistExport';
	import { downloadStringAsFile } from '#lib/download';
	import { loadSettingsFromFile, settingsToJson } from '#lib/externalSettings/index';
	import { configBackendCache } from '#lib/stores/backend';
	import {
		authTokenStore,
		backendInUseStore,
		invidiousAuthStore,
		invidiousInstanceStore,
		materialiousBackendStore,
		rawMasterKeyStore
	} from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';
	import { Separator } from '#lib/newui/ui/separator/index.js';

	// Subscriptions and the Invidious bridge (same handlers as ExportImport.svelte).
	let subscriptionsFile = $state<HTMLInputElement>();
	let settingsFile = $state<HTMLInputElement>();
	let playlistFiles = $state<HTMLInputElement>();

	async function importInvidiousSubs() {
		const importedSubs = await getSubscriptionsInvidious();

		addToast({
			data: { text: $_('layout.backendEngine.importingToMaterialious') },
			id: 'import-to-materialious',
			closeDelay: 0
		});

		await importSubscriptions(importedSubs);

		toaster.removeToast('import-to-materialious');

		addToast({ data: { text: $_('layout.backendEngine.importingToMaterialiousFinished') } });
	}

	async function exportMaterialiousSubs() {
		const subs = await getSubscriptions();

		addToast({
			data: { text: $_('layout.backendEngine.exportingToInvidious') },
			id: 'export-to-invidious',
			closeDelay: 0
		});

		await Promise.all(subs.map((sub) => postSubscribeInvidious(sub.authorId)));

		toaster.removeToast('export-to-invidious');

		addToast({ data: { text: $_('layout.backendEngine.exportingToInvidiousFinished') } });
	}

	async function pickSubscriptions(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = input.files;
		if (!files || files.length === 0) return;

		addToast({
			data: { text: $_('layout.export.importing') },
			id: 'importing-toast',
			closeDelay: 0
		});

		try {
			await importSubscriptionsFromFile(files[0]);

			toaster.removeToast('importing-toast');

			addToast({ data: { text: $_('layout.export.importingCompleted') } });
		} catch (errorMsg) {
			toaster.removeToast('importing-toast');

			addToast({ data: { text: (errorMsg as Error).message } });
		}
		input.value = '';
	}

	async function copySettings() {
		await Clipboard.write({ string: settingsToJson() });

		addToast({ data: { text: $_('player.share.copiedSuccess') } });
	}

	async function pickSettings(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = input.files;
		if (!files || files.length === 0) return;

		await loadSettingsFromFile(files[0]);
		input.value = '';
	}

	// Playlists (same logic as PlaylistImport.svelte).
	let materialiousAvailable = $derived(
		!!$rawMasterKeyStore &&
			($materialiousBackendStore
				? !!$configBackendCache?.internalAuth
				: isMaterialiousAccountActive())
	);
	let provider = $derived<'materialious' | 'invidious'>(
		materialiousAvailable ? 'materialious' : 'invidious'
	);
	let invidiousAvailable = $derived(
		($backendInUseStore !== 'yt' || !isYTBackend()) &&
			!!$invidiousAuthStore &&
			!!$invidiousInstanceStore
	);
	let providerReady = $derived(
		provider === 'materialious' ? materialiousAvailable : invidiousAvailable
	);
	let busy = $state(false);
	let reading = $state(false);
	let controller: AbortController | undefined;
	let disposed = false;
	let exportOpen = $state(false);
	let exportPlaylists = $state<PlaylistPage[]>([]);
	let exportPlaylistId = $state('');
	const exportTitle = $derived(
		exportPlaylists.find((playlist) => playlist.playlistId === exportPlaylistId)?.title ?? ''
	);
	const importToastId = `playlist-import-${Math.random().toString(36).slice(2)}`;
	const accountStores: Readable<unknown>[] = [
		authTokenStore,
		backendInUseStore,
		invidiousAuthStore,
		invidiousInstanceStore,
		materialiousBackendStore,
		configBackendCache,
		rawMasterKeyStore
	];
	const unsubscribers = accountStores.map((store) =>
		store.subscribe(() => {
			controller?.abort();
			exportOpen = false;
			exportPlaylists = [];
		})
	);
	onDestroy(() => {
		disposed = true;
		controller?.abort();
		toaster.removeToast(importToastId);
		unsubscribers.forEach((unsubscribe) => unsubscribe());
	});

	async function selectFiles(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = Array.from(input.files ?? []);
		input.value = '';
		if (!files.length || busy || reading) return;
		const destination = provider;
		const account = accountStores.map((store) => get(store));
		reading = true;
		try {
			const parsed = await Promise.all(
				files.map(async (file) => parsePlaylistFile(await file.text(), file.name))
			);
			if (disposed) return;
			if (accountStores.some((store, index) => get(store) !== account[index]))
				throw new Error($_('playlistImport.accountChanged'));
			reading = false;
			await startImport(parsed.flat(), destination);
		} catch (failure) {
			addToast({ data: { text: String(failure), icon: 'error' } });
		} finally {
			reading = false;
		}
	}

	async function startImport(
		playlists: ImportedPlaylist[],
		destination: 'materialious' | 'invidious'
	) {
		if (busy || disposed || !playlists.length) return;
		if (destination === 'materialious' ? !materialiousAvailable : !invidiousAvailable) {
			addToast({ data: { text: $_('playlistImport.signIn'), icon: 'error' } });
			return;
		}
		const account = accountStores.map((store) => get(store));
		const activeController = new AbortController();
		controller = activeController;
		busy = true;
		let failed = false;
		addToast({
			id: importToastId,
			data: { text: $_('playlistImport.importing'), icon: 'hourglass_top' },
			closeDelay: 0
		});
		const checkAccount = () => {
			if (
				activeController.signal.aborted ||
				accountStores.some((store, index) => get(store) !== account[index])
			)
				throw new Error($_('playlistImport.accountChanged'));
		};
		try {
			const results = await importPlaylists(playlists, {
				create: (title) =>
					postPersonalPlaylist(title, 'private', { signal: activeController.signal }, destination),
				add: (id, videoId) => addPlaylistVideo(id, videoId, { signal: activeController.signal }),
				checkAccount,
				signal: activeController.signal
			});
			failed =
				activeController.signal.aborted ||
				results.some((result) => result.status !== 'complete' || result.failures.length > 0);
		} catch {
			failed = true;
		} finally {
			toaster.removeToast(importToastId);
			addToast({
				data: {
					text: $_(failed ? 'playlistImport.incomplete' : 'playlistImport.finished'),
					icon: failed ? 'error' : 'done'
				}
			});
			invalidatePersonalPlaylists();
			controller = undefined;
			busy = false;
		}
	}

	async function chooseExportPlaylist() {
		if (busy || reading || disposed) return;
		const destination = provider;
		const activeController = new AbortController();
		controller = activeController;
		busy = true;
		try {
			exportPlaylists = await (destination === 'materialious'
				? getPersonalPlaylistsBackend({ signal: activeController.signal })
				: getPersonalPlaylistsInvidious({ signal: activeController.signal }));
			if (disposed || activeController.signal.aborted) return;
			if (!exportPlaylists.length) {
				addToast({ data: { text: $_('player.noPlaylists') } });
				return;
			}
			exportPlaylistId = exportPlaylists[0].playlistId;
			exportOpen = true;
		} catch (failure) {
			addToast({ data: { text: String(failure), icon: 'error' } });
		} finally {
			controller = undefined;
			busy = false;
		}
	}

	async function exportPlaylist() {
		const playlist = exportPlaylists.find((playlist) => playlist.playlistId === exportPlaylistId);
		if (busy || disposed || !playlist) return;
		const destination = provider;
		const activeController = new AbortController();
		controller = activeController;
		busy = true;
		exportOpen = false;
		addToast({ id: importToastId, data: { text: $_('playlistExport.exporting') }, closeDelay: 0 });
		try {
			const loadPage = destination === 'materialious' ? getPlaylistBackend : getPlaylistInvidious;
			const csv = await playlistToYouTubeCsv((page) =>
				loadPage(playlist.playlistId, page, { signal: activeController.signal })
			);
			if (disposed || activeController.signal.aborted) return;
			if (await downloadStringAsFile(csv, playlistExportFilename(playlist.title))) {
				addToast({ data: { text: $_('playlistExport.finished'), icon: 'done' } });
			}
		} catch (failure) {
			addToast({ data: { text: String(failure), icon: 'error' } });
		} finally {
			toaster.removeToast(importToastId);
			controller = undefined;
			busy = false;
		}
	}
</script>

<div data-slot="settings-section" class="flex flex-col gap-6">
	{#if ($invidiousAuthStore && $backendInUseStore === 'ivg') || $backendInUseStore === 'yt'}
		<Field.Set>
			<Field.Legend>{$_('pages.subscriptions')}</Field.Legend>
			<Field.Group>
				<div
					class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
				>
					<Button variant="outline" onclick={() => subscriptionsFile?.click()}>
						<FileUp />{$_('layout.export.importSub')}
					</Button>
					<input
						bind:this={subscriptionsFile}
						onchange={pickSubscriptions}
						accept=".json,.opml,.csv,.db"
						type="file"
						class="hidden"
					/>
					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Button {...props} variant="outline"
									><FileDown />{$_('layout.export.exportSub')}</Button
								>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="start">
							<DropdownMenu.Item onclick={() => exportSubscriptionsAsFile('InvidiousJSON')}>
								Invidious JSON
							</DropdownMenu.Item>
							<DropdownMenu.Item onclick={() => exportSubscriptionsAsFile('OPML')}>
								FreeTube/NewPipe/YT OPML
							</DropdownMenu.Item>
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</div>
				<Field.Description>{$_('layout.export.importSubSupported')}</Field.Description>
				<a
					class="text-primary w-fit text-sm underline underline-offset-4"
					href="https://docs.invidious.io/export-youtube-subscriptions/"
					target="_blank"
					rel="noopener noreferrer"
				>
					{$_('layout.export.youtubeSubscriptionsGuide')}
				</a>
			</Field.Group>
		</Field.Set>
		<Separator />
	{/if}

	{#if $invidiousAuthStore && $invidiousInstanceStore && $backendInUseStore === 'yt'}
		<Field.Set>
			<Field.Legend>{$_('layout.backendEngine.importExport')}</Field.Legend>
			<div
				class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
			>
				<Button variant="outline" onclick={exportMaterialiousSubs}>
					<CloudUpload />{$_('layout.backendEngine.exportToInvidious')}
				</Button>
				<Button variant="outline" onclick={importInvidiousSubs}>
					<CloudDownload />{$_('layout.backendEngine.importToMaterialious')}
				</Button>
			</div>
		</Field.Set>
		<Separator />
	{/if}

	<Field.Set>
		<Field.Legend>{$_('pages.playlists')}</Field.Legend>
		{#if materialiousAvailable || invidiousAvailable}
			<Field.Group>
				<Field.Field>
					<Field.Label for="playlist-import-provider">{$_('playlist.storage')}</Field.Label>
					<Select.Root type="single" bind:value={provider} disabled={busy || reading}>
						<Select.Trigger id="playlist-import-provider" class="w-full max-w-xs">
							{provider === 'materialious' ? 'Materialious' : 'Invidious'}
						</Select.Trigger>
						<Select.Content>
							<Select.Item
								value="materialious"
								label="Materialious"
								disabled={!materialiousAvailable}
							/>
							<Select.Item value="invidious" label="Invidious" disabled={!invidiousAvailable} />
						</Select.Content>
					</Select.Root>
				</Field.Field>
				<div
					class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
				>
					<Button
						variant="outline"
						disabled={busy || reading || !providerReady}
						onclick={() => playlistFiles?.click()}
					>
						<FileUp />{$_('playlistImport.selectFiles')}
					</Button>
					<input
						bind:this={playlistFiles}
						type="file"
						accept=".csv,.json,.db"
						multiple
						class="hidden"
						onchange={selectFiles}
					/>
					<Button
						variant="outline"
						disabled={busy || reading || !providerReady}
						onclick={chooseExportPlaylist}
					>
						<FileDown />{$_('playlistExport.title')}
					</Button>
				</div>
				<Field.Description>{$_('playlistImport.supported')}</Field.Description>
			</Field.Group>
		{:else}
			<p class="text-muted-foreground flex items-start gap-2 text-sm">
				<Info class="mt-0.5 size-4 shrink-0" />{$_('playlistImport.signIn')}
			</p>
		{/if}
	</Field.Set>
	<Separator />

	<Field.Set>
		<Field.Legend>{$_('layout.settings')}</Field.Legend>
		<div
			class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
		>
			<Button variant="outline" onclick={copySettings}>
				<ClipboardCopy />{$_('layout.export.exportToClipboard')}
			</Button>
			<Button
				variant="outline"
				onclick={() => downloadStringAsFile(settingsToJson(), 'materialious-settings.json')}
			>
				<FileDown />{$_('layout.export.exportToFile')}
			</Button>
			<Button variant="outline" onclick={() => settingsFile?.click()}>
				<FileUp />{$_('layout.export.importFromFile')}
			</Button>
			<input
				bind:this={settingsFile}
				onchange={pickSettings}
				accept=".json"
				type="file"
				class="hidden"
			/>
		</div>
	</Field.Set>
</div>

<Dialog.Root bind:open={exportOpen}>
	<Dialog.Content class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-sm">
		<Dialog.Header>
			<Dialog.Title>{$_('playlistExport.title')}</Dialog.Title>
		</Dialog.Header>
		<Field.Field>
			<Field.Label for="playlist-export-selection">{$_('playlistExport.playlist')}</Field.Label>
			<Select.Root type="single" bind:value={exportPlaylistId}>
				<Select.Trigger id="playlist-export-selection" class="w-full">
					{exportTitle}
				</Select.Trigger>
				<Select.Content>
					{#each exportPlaylists as playlist (playlist.playlistId)}
						<Select.Item value={playlist.playlistId} label={playlist.title} />
					{/each}
				</Select.Content>
			</Select.Root>
		</Field.Field>
		<Dialog.Footer>
			<Button variant="ghost" onclick={() => (exportOpen = false)}>
				{$_('playlistExport.cancel')}
			</Button>
			<Button onclick={exportPlaylist} disabled={busy || !exportPlaylistId}>
				{$_('playlistExport.download')}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
