<script lang="ts" module>
	import { activeCaptionTrack } from '#lib/store';
	import { writable } from 'svelte/store';

	export const loadingCaptionTrack = writable<string | null>(null);

	// The player controls outside this component address the currently mounted player.
	let controller:
		{ select: (track: string) => Promise<void>; hide: () => void; choose: () => void } | undefined;

	export function setTextTrackVisibility(visible: boolean) {
		controller?.choose();
		if (!visible) controller?.hide();
		else if (controller) void controller.select('');
	}

	export async function selectTextTrack(track: string) {
		controller?.choose();
		await controller?.select(track);
	}
</script>

<script lang="ts">
	import type { VideoPlay } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import { onMount, untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { get } from 'svelte/store';
	import { parseResponse, CaptionsRenderer } from 'media-captions';
	import { addToast } from '../Toast.svelte';
	import { getCaptionUrls, fetchCaption } from '#lib/player/captions';
	import {
		decideCaptions,
		isAutoTrack,
		normalizeCaptionRules,
		pickTrack,
		spokenLanguage,
		translatedUrl
	} from '#lib/player/captionRules';
	import {
		buildLines,
		charsPerLine,
		rollAt,
		sameRows,
		type RollRow
	} from '#lib/player/captionRoll';
	import { json3Url, parseJson3, type TimedWord } from '#lib/player/timedText';
	import { wordsFromCues } from '#lib/player/captionText';
	import { subtitleSettings, captionRules, captionPreview } from '#lib/store';
	import 'media-captions/styles/captions.css';
	import 'media-captions/styles/regions.css';

	let {
		video,
		playerElement,
		showControls
	}: {
		video: VideoPlay;
		playerElement?: HTMLMediaElement;
		showControls: boolean;
	} = $props();

	let captionElement: HTMLElement;
	let renderer: CaptionsRenderer | undefined;
	let loadedTrack: Awaited<ReturnType<typeof parseResponse>> | undefined;
	let bounds = $state({ left: 0, top: 0, width: 0, height: 0, controlsTop: 0 });
	let captionHeight = $derived(
		Math.max(
			0,
			bounds.height -
				(showControls
					? Math.max(bounds.height * 0.02, bounds.top + bounds.height - bounds.controlsTop + 8)
					: bounds.height * 0.02)
		)
	);
	type Track = { label: string; language_code: string; url: string; urls: string[] };
	type Loaded =
		| { kind: 'cues'; parsed: Awaited<ReturnType<typeof parseResponse>> }
		| { kind: 'roll'; words: TimedWord[] };

	function withUrls(track: { label: string; language_code: string; url: string }): Track {
		return { ...track, urls: getCaptionUrls(track, video.fallbackPatch) };
	}

	let tracks = $derived(video.captions.map(withUrls).filter((track) => track.urls.length > 0));
	// Machine translations picked by a rule: not in the player menu, selectable by url.
	let extraTracks: Track[] = [];
	let generation = 0;
	let lastTrack = '';
	let appliedFor = '';
	let userChose = false;
	let lastTime = 0;
	const cachedTracks = new SvelteMap<string, Loaded>();

	// Rolling (automatic) captions.
	let rolling = $state(false);
	let rollWords = $state.raw<TimedWord[]>([]);
	let rollRows = $state.raw<RollRow[]>([]);
	const fontPx = $derived((bounds.height / 100) * $subtitleSettings.fontSize);
	const rollLines = $derived(
		buildLines(rollWords, { maxChars: charsPerLine(bounds.width, fontPx) })
	);
	const sampleRows = $derived<RollRow[]>([
		{ key: 0, text: $_('player.captionSampleFirst') },
		{ key: 1, text: $_('player.captionSampleSecond') }
	]);
	const previewing = $derived($captionPreview && $activeCaptionTrack === null);
	const shownRows = $derived(previewing ? sampleRows : rollRows);
	const rowAlign = $derived(
		$subtitleSettings.alignment === 'start'
			? 'flex-start'
			: $subtitleSettings.alignment === 'end'
				? 'flex-end'
				: 'center'
	);
	const boxStyle = $derived(
		`left:${bounds.left}px;top:${bounds.top}px;width:${bounds.width}px;height:${captionHeight}px;` +
			`--cue-color:${$subtitleSettings.color};--cue-bg-color:${$subtitleSettings.backgroundColor};` +
			`--cue-font-size:${fontPx}px;--cue-text-shadow:${$subtitleSettings.textShadow};` +
			`--user-cue-alignment:${$subtitleSettings.alignment ?? 'center'};--roll-align:${rowAlign};` +
			`font-family:${
				!$subtitleSettings.fontFamily || $subtitleSettings.fontFamily === 'inherit'
					? 'var(--font)'
					: $subtitleSettings.fontFamily
			}`
	);

	function rollTo(time: number) {
		lastTime = time;
		if (!rolling) return;
		const rows = rollAt(rollLines, time);
		if (!sameRows(rows, rollRows)) rollRows = rows;
	}

	$effect(() => {
		void rollLines;
		untrack(() => rollTo(lastTime));
	});

	async function load(track: Track): Promise<Loaded> {
		const timed = isAutoTrack(track) ? json3Url(track.url) : undefined;
		if (timed && video.fallbackPatch === 'youtubejs') {
			try {
				const response = await fetchCaption(getCaptionUrls({ ...track, url: timed }, 'youtubejs'));
				if (response) {
					const result = parseJson3(await response.text());
					if (result.wordTimed && result.words.length > 0) {
						return { kind: 'roll', words: result.words };
					}
				}
			} catch {
				// Word timings are an upgrade: cue display is the fallback.
			}
		}
		const response = await fetchCaption(track.urls);
		if (!response) throw new Error('Caption fetch failed');
		const parsed = await parseResponse(response);
		// A machine translation has no word timings: its cues roll like speech,
		// so a long cue never stands as a block of text.
		if (/[?&]tlang=/.test(track.url)) {
			const words = wordsFromCues(parsed.cues);
			if (words.length > 0) return { kind: 'roll', words };
		}
		return { kind: 'cues', parsed };
	}

	const ruleTracks = () =>
		tracks.map(({ url, label, language_code }) => ({ url, label, language_code }));
	// The spoken language is the original audio's first (a dubbed video also lists a caption track per dub).
	const spoken = () => spokenLanguage(ruleTracks(), video.audioLanguage);

	function applyRules() {
		const decision = decideCaptions(
			normalizeCaptionRules(get(captionRules)),
			ruleTracks(),
			spoken()
		);
		if (decision.kind === 'off') return;
		if (decision.kind === 'track') {
			void select(decision.track.url);
			return;
		}
		const url = translatedUrl(decision.track.url, decision.lang);
		extraTracks = [
			withUrls({
				label: `${decision.track.label} > ${decision.lang}`,
				language_code: decision.lang,
				url
			})
		];
		void select(url);
	}

	async function select(trackId: string) {
		const all = [...tracks, ...extraTracks];
		const track =
			all.find((item) => item.url === trackId) ??
			all.find((item) => item.language_code === trackId) ??
			(!trackId
				? (all.find((item) => item.url === lastTrack) ??
					tracks.find(
						(item) =>
							item.url ===
							pickTrack(normalizeCaptionRules(get(captionRules)), ruleTracks(), spoken())?.url
					) ??
					tracks[0])
				: undefined);
		if (!track || !renderer) return;
		const request = ++generation;
		try {
			let loaded = untrack(() => cachedTracks.get(track.url));
			if (!loaded) {
				loadingCaptionTrack.set(track.url);
				loaded = await load(track);
				if (request !== generation || !renderer) return;
				cachedTracks.set(track.url, loaded);
			} else {
				loadingCaptionTrack.set(null);
			}
			if (request !== generation || !renderer) return;
			if (loaded.kind === 'roll') {
				renderer.reset();
				loadedTrack = undefined;
				rollWords = loaded.words;
				rolling = true;
			} else {
				rolling = false;
				rollWords = [];
				rollRows = [];
				renderer.changeTrack(loaded.parsed);
				loadedTrack = loaded.parsed;
			}
			rollTo(lastTime);
			lastTrack = track.url;
			activeCaptionTrack.set(track.url);
		} catch {
			if (request === generation) addToast({ data: { text: $_('player.captionsFetchFailed') } });
		} finally {
			if (request === generation) loadingCaptionTrack.set(null);
		}
	}

	function hide() {
		generation++;
		rolling = false;
		rollRows = [];
		loadingCaptionTrack.set(null);
		activeCaptionTrack.set(null);
	}

	onMount(() => {
		renderer = new CaptionsRenderer(captionElement);
		const instance = {
			select,
			hide,
			choose: () => {
				userChose = true;
			}
		};
		controller = instance;
		return () => {
			generation++;
			renderer?.destroy();
			renderer = undefined;
			if (controller === instance) {
				loadingCaptionTrack.set(null);
				controller = undefined;
				activeCaptionTrack.set(null);
			}
		};
	});

	// The video's details can arrive while it plays (a new object, the same video): only
	// another video resets the captions.
	const videoId = $derived(video.videoId);

	$effect(() => {
		// Reset on navigation even when the player component is reused.
		void videoId;
		generation++;
		lastTrack = '';
		appliedFor = '';
		userChose = false;
		extraTracks = [];
		cachedTracks.clear();
		loadingCaptionTrack.set(null);
		loadedTrack = undefined;
		rolling = false;
		rollWords = [];
		rollRows = [];
		renderer?.reset();
		activeCaptionTrack.set(null);
	});

	$effect(() => {
		// The caption rules pick a track once per video, as soon as it has tracks.
		const id = videoId;
		if (!renderer || tracks.length === 0) return;
		untrack(() => {
			if (appliedFor === id || userChose) return;
			appliedFor = id;
			applyRules();
		});
	});

	$effect(() => {
		const element = playerElement;
		if (!(element instanceof HTMLVideoElement)) return;
		const parent = captionElement.parentElement;
		if (!parent) return;
		// The web player's bar is #player-controls; the TV watch screen keeps its own
		// bar beside the player, so the captions rise above that one.
		// A Short has no bar: its captions stay above the column of actions.
		const controls =
			parent.closest('.slide')?.querySelector<HTMLElement>('.actions') ??
			parent.querySelector<HTMLElement>('[data-controls-bar]') ??
			parent.querySelector<HTMLElement>('#player-controls') ??
			parent.closest('.tv-watch')?.querySelector<HTMLElement>('.tv-controls-bottom') ??
			null;
		const measure = () => {
			const box = element.getBoundingClientRect();
			const parentBox = parent.getBoundingClientRect();
			const ratio =
				element.videoWidth && element.videoHeight
					? element.videoWidth / element.videoHeight
					: box.width / box.height;
			const width = Math.min(box.width, box.height * ratio);
			const height = Math.min(box.height, box.width / ratio);
			if (Number.isFinite(width) && Number.isFinite(height))
				bounds = {
					left: box.left - parentBox.left + (box.width - width) / 2,
					top: box.top - parentBox.top + (box.height - height) / 2,
					width,
					height,
					controlsTop: controls
						? controls.getBoundingClientRect().top - parentBox.top
						: box.bottom - parentBox.top - Math.min(80, height * 0.2)
				};
		};
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		observer.observe(parent);
		if (controls) observer.observe(controls);
		element.addEventListener('loadedmetadata', measure);
		element.addEventListener('resize', measure);
		measure();
		return () => {
			observer.disconnect();
			element.removeEventListener('loadedmetadata', measure);
			element.removeEventListener('resize', measure);
		};
	});

	$effect(() => {
		// Rebuild cue positions after the renderer has processed its resize. Its
		// cached starting boxes otherwise retain positions from the old overlay.
		void captionHeight;
		void bounds.width;
		const timer = setTimeout(() => {
			if (renderer && loadedTrack) renderer.changeTrack(loadedTrack);
		}, 100);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		const element = playerElement;
		const offset = $subtitleSettings.offset ?? 0;
		if (!element) return;
		let frame = 0;
		const update = () => {
			const time = element.currentTime - offset;
			if (renderer) renderer.currentTime = time;
			rollTo(time);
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
		element.addEventListener('seeked', update);
		element.addEventListener('seeking', update);
		if (!element.paused) start();
		else update();
		return () => {
			cancelAnimationFrame(frame);
			element.removeEventListener('play', start);
			element.removeEventListener('pause', stop);
			element.removeEventListener('ended', stop);
			element.removeEventListener('seeked', update);
			element.removeEventListener('seeking', update);
		};
	});
</script>

<div
	id="captions"
	class:hide={$activeCaptionTrack === null || rolling}
	bind:this={captionElement}
	style={boxStyle}
></div>
{#if (rolling && $activeCaptionTrack !== null) || previewing}
	<div id="captions-roll" style={boxStyle}>
		{#each shownRows as row (row.key)}
			<span class="roll-line">{row.text}</span>
		{/each}
	</div>
{/if}

<style>
	#captions {
		--overlay-padding: 0px;
		margin: 0;
		clip-path: inset(0);
	}
	#captions :global([part='cue-display']) {
		text-align: var(--user-cue-alignment);
	}
	#captions-roll {
		position: absolute;
		margin: 0;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		align-items: var(--roll-align);
		padding: 0 4% 2%;
		overflow: hidden;
		pointer-events: none;
		color: var(--cue-color);
		font-size: var(--cue-font-size);
		line-height: 1.4;
		text-shadow: var(--cue-text-shadow);
	}
	.roll-line {
		max-width: 100%;
		padding: 0.05em 0.4em;
		background: var(--cue-bg-color);
		white-space: nowrap;
		overflow: hidden;
		animation: roll-in 0.16s ease-out;
	}
	@keyframes roll-in {
		from {
			opacity: 0;
			transform: translateY(0.7em);
		}
	}
</style>
