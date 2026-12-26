<script lang="ts">
	import Fuse from 'fuse.js';
	import { onMount, untrack } from 'svelte';
	import { get } from 'svelte/store';
	import { parseResponse } from 'media-captions';
	import type { VideoPlay } from '#lib/api/model';
	import { _, locale } from '#lib/i18n/index';
	import { captionName } from '#lib/languageNames';
	import { videoLength } from '#lib/numbers';
	import { fetchCaption, getCaptionUrls } from '#lib/player/captions';
	import { transcriptLines, type TranscriptLine } from '#lib/player/transcript';
	import { activeCaptionTrack, subtitleSettings } from '#lib/store';
	import { Checkbox } from '#lib/newui/ui/checkbox/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Label } from '#lib/newui/ui/label/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';

	interface Props {
		video: VideoPlay;
		playerElement?: HTMLMediaElement;
		onSeek: (time: number) => void;
	}

	let { video, playerElement, onSeek }: Props = $props();
	let currentTime = $state(0);
	const captionTime = $derived(currentTime - ($subtitleSettings.offset ?? 0));
	let cues: TranscriptLine[] = $state.raw([]);
	let isLoading = $state(false);
	let hasError = $state(false);
	let hasTranscript = $state(false);
	let autoScroll = $state(true);
	let search = $state('');
	let language = $state('');
	let scrollable: HTMLElement | undefined = $state();
	let requestId = 0;
	// The first language is chosen for the viewer; after that the choice is theirs.
	let chosen = false;
	let panel: HTMLElement | null = $state(null);

	// On a narrow screen the panel opens under the comments: it is brought into view.
	onMount(() => {
		const box = panel?.getBoundingClientRect();
		if (box && (box.top < 0 || box.top > window.innerHeight / 2))
			panel?.scrollIntoView({ block: 'center' });
	});

	// The track in use, else the video's own language, else the first; a plain
	// video's captions arrive after the panel may already be open.
	$effect(() => {
		const captions = video.captions ?? [];
		if (chosen || captions.length === 0) return;
		untrack(() => {
			const active = captions.findIndex((caption) => caption.url === get(activeCaptionTrack));
			const own = captions.findIndex(
				(caption) =>
					!!video.audioLanguage &&
					caption.language_code.split('-')[0] === video.audioLanguage.split('-')[0]
			);
			chosen = true;
			void onCaptionChange(String(active >= 0 ? active : Math.max(own, 0)));
		});
	});

	const searchIndex = $derived(new Fuse(cues, { keys: ['text'] }));
	const visibleCues = $derived.by(() => {
		if (!search.trim()) return cues;
		const matches = new Set(searchIndex.search(search.trim()).map((result) => result.item));
		return cues.filter((cue) => matches.has(cue));
	});
	const activeCue = $derived(
		visibleCues.find((cue) => captionTime >= cue.startTime && captionTime < cue.endTime)
	);

	$effect(() => {
		if (!autoScroll || !activeCue || !scrollable) return;
		const line = scrollable.querySelector<HTMLElement>('[aria-current="true"]');
		if (line) {
			const top =
				line.getBoundingClientRect().top -
				scrollable.getBoundingClientRect().top +
				scrollable.scrollTop -
				scrollable.clientTop;
			if (
				top < scrollable.scrollTop ||
				top + line.offsetHeight > scrollable.scrollTop + scrollable.clientHeight
			) {
				scrollable.scrollTop = top - scrollable.clientHeight / 2 + line.offsetHeight / 2;
			}
		}
	});

	$effect(() => {
		const element = playerElement;
		if (!element) return;
		let frame = 0;
		const update = () => {
			currentTime = element.currentTime;
		};
		const tick = () => {
			update();
			frame = requestAnimationFrame(tick);
		};
		const start = () => {
			cancelAnimationFrame(frame);
			tick();
		};
		const stop = () => {
			cancelAnimationFrame(frame);
			update();
		};
		element.addEventListener('play', start);
		element.addEventListener('pause', stop);
		element.addEventListener('ended', stop);
		element.addEventListener('seeking', update);
		element.addEventListener('seeked', update);
		if (element.paused) update();
		else start();
		return () => {
			cancelAnimationFrame(frame);
			element.removeEventListener('play', start);
			element.removeEventListener('pause', stop);
			element.removeEventListener('ended', stop);
			element.removeEventListener('seeking', update);
			element.removeEventListener('seeked', update);
		};
	});

	async function onCaptionChange(value: string) {
		chosen = true;
		language = value;
		const id = ++requestId;
		const caption = value === '' ? undefined : video.captions[Number(value)];
		cues = [];
		search = '';
		hasTranscript = false;
		hasError = false;
		isLoading = !!caption;
		if (!caption) return;

		try {
			const response = await fetchCaption(getCaptionUrls(caption, video.fallbackPatch));
			if (!response) throw new Error('Caption fetch failed');
			const transcript = await parseResponse(response);
			if (id !== requestId) return;
			cues = transcriptLines(transcript.cues);
			hasTranscript = true;
		} catch {
			if (id === requestId) hasError = true;
		} finally {
			if (id === requestId) isLoading = false;
		}
	}

	const languageLabel = $derived.by(() => {
		if (language === '') return $_('selectLang');
		const caption = video.captions[Number(language)];
		return caption ? captionName(caption, $locale, $_) : '';
	});
</script>

<Card.Root bind:ref={panel} class="gap-0 py-0">
	<div class="flex flex-col gap-3 p-3">
		<span class="text-sm font-medium">{$_('transcript')}</span>
		<Select.Root type="single" value={language} onValueChange={onCaptionChange}>
			<Select.Trigger class="w-full" aria-label={$_('language')}>{languageLabel}</Select.Trigger>
			<Select.Content>
				<Select.Item value="">{$_('selectLang')}</Select.Item>
				{#each video.captions as caption, index (index)}
					<Select.Item value={String(index)}>{captionName(caption, $locale, $_)}</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
		{#if hasTranscript && cues.length > 0}
			<Input
				type="search"
				bind:value={search}
				placeholder={$_('searchPlaceholder')}
				aria-label={$_('searchPlaceholder')}
			/>
			<div class="flex items-center gap-2">
				<Checkbox id="transcript-scroll" bind:checked={autoScroll} />
				<Label for="transcript-scroll">{$_('transcriptAutoScroll')}</Label>
			</div>
		{/if}
	</div>
	<div
		class="flex max-h-96 min-h-16 flex-col overflow-y-auto border-t"
		role="region"
		aria-label={$_('transcript')}
		bind:this={scrollable}
	>
		{#if isLoading}
			<div class="flex justify-center p-4"><Spinner /></div>
		{:else if hasError}
			<p class="p-3 text-sm" role="alert">{$_('transcriptLoadError')}</p>
		{:else if hasTranscript}
			{#if cues.length === 0}
				<p class="p-3 text-sm">{$_('noCaptionData')}</p>
			{:else if visibleCues.length === 0}
				<p class="p-3 text-sm">{$_('noResult')}</p>
			{:else}
				{#each visibleCues as item (item)}
					{@const isCurrent = captionTime >= item.startTime && captionTime < item.endTime}
					{@const start = Math.max(0, item.startTime + ($subtitleSettings.offset ?? 0))}
					<button
						type="button"
						class={[
							'hover:bg-muted flex items-start gap-3 px-3 py-2 text-start text-sm',
							isCurrent && 'bg-muted'
						]}
						aria-current={isCurrent ? 'true' : undefined}
						onclick={() => onSeek(start)}
					>
						<span class="text-muted-foreground tabular-nums">{videoLength(start)}</span>
						<span class="break-words whitespace-pre-line">{item.text}</span>
					</button>
				{/each}
			{/if}
		{/if}
	</div>
</Card.Root>
