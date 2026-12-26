<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import ISO6391 from 'iso-639-1';
	import { Capacitor } from '@capacitor/core';
	import { SvelteSet } from 'svelte/reactivity';
	import { PUBLIC_DOWNLOAD_DISABLED, PUBLIC_REQUIRE_BROWSER_COMPANION } from '$app/env/public';
	import {
		getDownloadFormats,
		isDownloadSupported,
		startDownload,
		type AvailableFormats,
		type DownloadSelection
	} from '#lib/api/index';
	import type { VideoPlay } from '#lib/api/model';
	import { addToast } from '#lib/components/Toast.svelte';
	import { _, locale } from '#lib/i18n/index';
	import { audioName } from '#lib/languageNames';
	import { isOwnBackend } from '#lib/shared/index';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import { Label } from '#lib/newui/ui/label/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import * as ToggleGroup from '#lib/newui/ui/toggle-group/index.js';
	import ActionTip from './ActionTip.svelte';

	let { video }: { video: VideoPlay } = $props();

	let open = $state(false);
	let formats: AvailableFormats | null = $state(null);
	let loading = $state(false);
	let loadError = $state(false);
	let downloading = $state(false);
	let progress = $state(-1);

	let downloadType = $state<'merged' | 'audio'>('merged');
	let selectedQuality = $state('best');
	let selectedContainer = $state<'mp4' | 'webm'>('mp4');
	let selectedAudioKey = $state('best');

	type FormatRow = AvailableFormats['formats'][number];

	const WEBM_VIDEO_CODECS = ['vp8', 'vp9', 'vp09', 'av01'];
	const WEBM_AUDIO_CODECS = ['opus', 'vorbis'];

	function formatFamily(format: FormatRow): 'mp4' | 'webm' | null {
		const codec = format.codec?.toLowerCase() ?? '';

		if (codec) {
			if (codec.startsWith('avc') || codec.startsWith('mp4a')) return 'mp4';
			if (
				WEBM_VIDEO_CODECS.some((prefix) => codec.startsWith(prefix)) ||
				WEBM_AUDIO_CODECS.some((prefix) => codec.startsWith(prefix))
			) {
				return 'webm';
			}
			return null;
		}

		if (format.container === 'mp4') return 'mp4';
		if (format.container === 'webm') return 'webm';
		return null;
	}

	const containerOptions = $derived.by(() => {
		const all: ('mp4' | 'webm')[] = ['mp4', 'webm'];
		if (!formats) return all;

		const options = all.filter((container) =>
			formats!.formats.some(
				(format) => format.hasVideo && format.qualityLabel && formatFamily(format) === container
			)
		);

		return options.length > 0 ? options : all;
	});

	const qualityOptions: string[] = $derived.by(() => {
		if (!formats) return [];

		return Array.from(
			new Set(
				formats.formats
					.filter((format) => format.hasVideo && format.qualityLabel)
					.filter((format) => formatFamily(format) === selectedContainer)
					.map((format) => format.qualityLabel as string)
			)
		).sort((a, b) => {
			const aHeight = parseInt(a, 10);
			const bHeight = parseInt(b, 10);
			if (Number.isFinite(aHeight) && Number.isFinite(bHeight)) return bHeight - aHeight;
			return b.localeCompare(a);
		});
	});

	function audioFormatKey(format: FormatRow): string {
		return `${format.itag}-${format.audioTrackId ?? ''}-${format.language ?? ''}-${format.container}-${Math.round((format.bitrate ?? 0) / 1000)}`;
	}

	const audioOptions = $derived.by(() => {
		if (!formats) return [];

		const candidates = formats.formats.filter((format) => format.hasAudio && !format.hasVideo);
		const compatible = candidates.filter((format) => formatFamily(format) === selectedContainer);
		const seen = new SvelteSet<string>();

		return (compatible.length > 0 ? compatible : candidates)
			.filter((format) => {
				const key = `${format.audioTrackId ?? format.language ?? 'x'}-${format.container}-${Math.round((format.bitrate ?? 0) / 1000)}`;
				if (seen.has(key)) return false;
				seen.add(key);
				return true;
			})
			.sort((a, b) => {
				const langCompare = (a.language ?? '').localeCompare(b.language ?? '');
				if (langCompare !== 0) return langCompare;
				return (b.bitrate ?? 0) - (a.bitrate ?? 0);
			});
	});

	$effect(() => {
		if (!formats) return;

		if (!containerOptions.includes(selectedContainer)) selectedContainer = containerOptions[0];
		if (selectedQuality !== 'best' && !qualityOptions.includes(selectedQuality)) {
			selectedQuality = 'best';
		}
		if (
			selectedAudioKey !== 'best' &&
			!audioOptions.some((format) => audioFormatKey(format) === selectedAudioKey)
		) {
			selectedAudioKey = 'best';
		}
	});

	function audioLabel(format: FormatRow): string {
		const parts: string[] = [];

		if (format.language && format.language !== 'und') {
			const fallback = format.audioTrackName || ISO6391.getName(format.language) || format.language;
			parts.push(audioName(format.language, format.audioTrackName, $locale, fallback, $_));
		} else if (format.audioTrackName) {
			parts.push(format.audioTrackName);
		}
		if (format.bitrate) parts.push(`${Math.round(format.bitrate / 1000)} kbps`);
		if (format.container && format.container !== 'unknown') {
			parts.push(format.container.toUpperCase());
		}

		return parts.join(' · ');
	}

	async function loadFormats() {
		if (formats || loading || downloading) return;

		loading = true;
		loadError = false;

		try {
			formats = await getDownloadFormats(video);
		} catch {
			loadError = true;
		} finally {
			loading = false;
		}
	}

	function buildSelection(): DownloadSelection {
		const audioFormat =
			selectedAudioKey !== 'best'
				? formats?.formats.find((format) => audioFormatKey(format) === selectedAudioKey)
				: undefined;

		if (downloadType === 'audio') {
			return {
				type: 'audio',
				itag: audioFormat?.itag,
				language: audioFormat?.language ?? undefined,
				audioTrackId: audioFormat?.audioTrackId,
				format: selectedContainer
			};
		}

		return {
			type: 'merged',
			quality: selectedQuality === 'best' ? undefined : selectedQuality,
			itag: audioFormat?.itag,
			language: audioFormat?.language ?? undefined,
			audioTrackId: audioFormat?.audioTrackId,
			format: selectedContainer,
			codec: selectedContainer === 'webm' ? 'vp9' : 'avc1'
		};
	}

	async function openDialog() {
		open = true;
		downloadType = 'merged';
		selectedQuality = 'best';
		selectedContainer = 'mp4';
		selectedAudioKey = 'best';
		await loadFormats();
	}

	async function startDialogDownload() {
		if (downloading || !formats) return;

		open = false;
		downloading = true;
		progress = -1;

		try {
			const result = await startDownload(video, buildSelection(), (value) => {
				progress = value;
			});

			const platform = Capacitor.getPlatform();
			if (platform === 'android' || platform === 'electron' || isOwnBackend()) {
				if (result.error) {
					addToast({ data: { text: result.error, icon: 'error' } });
				} else if (result.canceled) {
					addToast({ data: { text: $_('player.downloadCanceled'), icon: 'close' } });
				} else {
					const text =
						platform === 'android'
							? $_('downloadedCompletedAndroid')
							: $_('player.downloadComplete');
					addToast({ data: { text, icon: 'download_done' } });
				}
			}
		} catch (err) {
			addToast({
				data: {
					text: err instanceof Error ? err.message : $_('player.downloadFailed'),
					icon: 'error'
				}
			});
		} finally {
			downloading = false;
		}
	}
</script>

{#if PUBLIC_DOWNLOAD_DISABLED !== 'true' && PUBLIC_REQUIRE_BROWSER_COMPANION !== 'true' && isDownloadSupported() && !video.liveNow}
	<ActionTip label={$_('player.download')}>
		{#snippet trigger({ props })}
			<Button
				{...props}
				variant="secondary"
				size={downloading && progress >= 0 ? 'default' : 'icon'}
				class="@max-2xl:w-auto @max-2xl:gap-1.5 @max-2xl:px-3"
				aria-label={$_('player.download')}
				disabled={downloading}
				onclick={openDialog}
			>
				{#if downloading}
					<Spinner />
					{#if progress >= 0}{Math.round(progress)}%{/if}
				{:else}
					<Download />
					<span class="@2xl:hidden">{$_('player.download')}</span>
				{/if}
			</Button>
		{/snippet}
	</ActionTip>

	<Dialog.Root bind:open>
		<Dialog.Content class="max-w-md">
			<Dialog.Header>
				<Dialog.Title>{$_('player.download')}</Dialog.Title>
			</Dialog.Header>

			{#if loading}
				<div class="flex justify-center py-6"><Spinner class="size-6" /></div>
			{:else if loadError}
				<div class="flex items-center justify-between gap-2">
					<span>{$_('player.downloadFailed')}</span>
					<Button
						variant="outline"
						size="icon"
						aria-label={$_('player.retry')}
						onclick={loadFormats}
					>
						<RefreshCw />
					</Button>
				</div>
			{:else if formats}
				<div class="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
					<div class="flex flex-col gap-2">
						<Label>{$_('player.downloadType')}</Label>
						<ToggleGroup.Root
							type="single"
							variant="outline"
							spacing={2}
							class="flex-wrap"
							value={downloadType}
							onValueChange={(value) => value && (downloadType = value as 'merged' | 'audio')}
						>
							<ToggleGroup.Item value="merged">{$_('player.downloadVideoAudio')}</ToggleGroup.Item>
							<ToggleGroup.Item value="audio">{$_('player.downloadAudio')}</ToggleGroup.Item>
						</ToggleGroup.Root>
					</div>

					{#if downloadType === 'merged' && qualityOptions.length > 0}
						<div class="flex flex-col gap-2">
							<Label>{$_('player.controls.quality')}</Label>
							<ToggleGroup.Root
								type="single"
								variant="outline"
								spacing={2}
								class="flex-wrap"
								value={selectedQuality}
								onValueChange={(value) => value && (selectedQuality = value)}
							>
								<ToggleGroup.Item value="best">{$_('player.downloadBest')}</ToggleGroup.Item>
								{#each qualityOptions as quality (quality)}
									<ToggleGroup.Item value={quality}>{quality}</ToggleGroup.Item>
								{/each}
							</ToggleGroup.Root>
						</div>
					{/if}

					{#if audioOptions.length > 0}
						<div class="flex flex-col gap-2">
							<Label>{$_('player.controls.language')}</Label>
							<ToggleGroup.Root
								type="single"
								variant="outline"
								spacing={2}
								class="flex-wrap"
								value={selectedAudioKey}
								onValueChange={(value) => value && (selectedAudioKey = value)}
							>
								<ToggleGroup.Item value="best">{$_('player.downloadBest')}</ToggleGroup.Item>
								{#each audioOptions as format (audioFormatKey(format))}
									<ToggleGroup.Item value={audioFormatKey(format)}>
										{audioLabel(format)}
									</ToggleGroup.Item>
								{/each}
							</ToggleGroup.Root>
						</div>
					{/if}

					<div class="flex flex-col gap-2">
						<Label>{$_('player.downloadFormat')}</Label>
						<Select.Root
							type="single"
							value={selectedContainer}
							onValueChange={(value) => (selectedContainer = value as 'mp4' | 'webm')}
						>
							<Select.Trigger class="w-32">{selectedContainer.toUpperCase()}</Select.Trigger>
							<Select.Content>
								{#each containerOptions as container (container)}
									<Select.Item value={container}>{container.toUpperCase()}</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</div>
				<Dialog.Footer>
					<Button onclick={startDialogDownload} disabled={downloading}>
						<Download />
						{$_('player.download')}
					</Button>
				</Dialog.Footer>
			{/if}
		</Dialog.Content>
	</Dialog.Root>
{/if}
