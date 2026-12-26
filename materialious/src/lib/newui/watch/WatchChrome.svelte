<script lang="ts">
	import AlarmClock from '@lucide/svelte/icons/alarm-clock';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import FileText from '@lucide/svelte/icons/file-text';
	import RectangleHorizontal from '@lucide/svelte/icons/rectangle-horizontal';
	import { resolve } from '$app/paths';
	import type { Comments, ReturnYTDislikes, VideoPlay } from '#lib/api/model';
	import type { ParsedDescription } from '#lib/description';
	import { _, locale } from '#lib/i18n/index';
	import { letterCase } from '#lib/letterCasing';
	import {
		interfaceWatchOnYouTubeButton,
		playerIsInWindowFullscreen,
		playerTheatreModeIsActive,
		playlistCacheStore
	} from '#lib/store';
	import { humanizeSeconds } from '#lib/time';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Skeleton } from '#lib/newui/ui/skeleton/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import ActionTip from './ActionTip.svelte';
	import Chapters from './Chapters.svelte';
	import ChannelRow from './ChannelRow.svelte';
	import PlayOnTv from '#lib/newui/remote/PlayOnTv.svelte';
	import { isOwnBackend } from '#lib/shared/index';
	import LoadError from '#lib/newui/LoadError.svelte';
	import CommentsSection from './Comments.svelte';
	import Description from './Description.svelte';
	import DownloadDialog from './DownloadDialog.svelte';
	import LikeButton from './LikeButton.svelte';

	import SaveMenu from './SaveMenu.svelte';
	import ShareMenu from './ShareMenu.svelte';
	import SleepTimerDialog from './SleepTimerDialog.svelte';
	import TranscriptPanel from './TranscriptPanel.svelte';
	import UpNext from './UpNext.svelte';

	interface Props {
		video: VideoPlay;
		content: ParsedDescription;
		playlistId: string | null;
		comments: Comments | null;
		commentsFailed: boolean;
		onRetryComments: () => void;
		commentSort: 'top' | 'new';
		returnYTDislikes: Promise<ReturnYTDislikes> | null;
		playerElement?: HTMLMediaElement;
		playerCurrentTime: number;
		/** Shown in place of the player for premium videos and premieres. */
		placeholder: { text: string; time?: string } | null;
		showTranscript: boolean;
		onToggleTranscript: () => void;
		onToggleTheatre: () => void;
		onSeek: (time: number) => void;
		onSortComments: (sort: 'top' | 'new') => void;
		onLoadMoreComments: () => void;
		sleepTimer: {
			available: boolean;
			remaining: number;
			showAndroidOptions: boolean;
			add: (seconds: number) => void;
			disable: () => void;
		};
	}

	let {
		video,
		content,
		playlistId,
		comments,
		commentsFailed,
		onRetryComments,
		commentSort,
		returnYTDislikes,
		playerElement,
		playerCurrentTime,
		placeholder,
		showTranscript,
		onToggleTranscript,
		onToggleTheatre,
		onSeek,
		onSortComments,
		onLoadMoreComments,
		sleepTimer
	}: Props = $props();

	let sleepOpen = $state(false);

	// The list being played, kept when a change to any playlist (a Like, a save) empties the cache.
	let listRead = $state.raw<
		{ id: string; list: (typeof $playlistCacheStore)[string] } | undefined
	>();
	$effect(() => {
		if (playlistId && playlistId in $playlistCacheStore)
			listRead = { id: playlistId, list: $playlistCacheStore[playlistId] };
	});
	const playlist = $derived.by(() => {
		if (!playlistId) return undefined;
		return (
			$playlistCacheStore[playlistId] ?? (listRead?.id === playlistId ? listRead.list : undefined)
		);
	});

	// Player and Up next sit side by side on a wide content area; theatre and
	// fullscreen give the player the whole width and Up next moves below.
	const split = $derived(!$playerTheatreModeIsActive && !$playerIsInWindowFullscreen);

	const time = () => Math.round(playerCurrentTime);
	const shares = $derived([
		{
			type: 'materialious' as const,
			path: resolve('/(app)/watch/[slug]', { slug: video.videoId }),
			param: { key: 'time', value: time }
		},
		{
			type: 'invidious' as const,
			path: `/watch?v=${video.videoId}`,
			param: { key: 't', value: time }
		},
		{
			type: 'invidious redirect' as const,
			path: `/watch?v=${video.videoId}`,
			param: { key: 't', value: time }
		},
		{
			type: 'youtube' as const,
			path: `/watch?v=${video.videoId}`,
			param: { key: 't', value: time }
		}
	]);
</script>

<div data-slot="watch" class="contents">
	<div
		class={[
			'order-1 flex min-w-0 flex-col gap-4 px-4 pb-4 @4xl:px-0 @4xl:pb-0',
			split && '@4xl:col-start-1 @4xl:row-start-2'
		]}
	>
		{#if placeholder}
			<Card.Root class="h-[50vh] items-center justify-center text-center">
				<span class="text-lg font-medium">{placeholder.text}</span>
				{#if placeholder.time}<span class="text-muted-foreground">{placeholder.time}</span>{/if}
			</Card.Root>
		{/if}

		{#if video.detailsPending && !video.title}
			<Skeleton class="h-7 w-2/3" />
		{:else}
			<h1 class="text-xl font-semibold break-words">{letterCase(video.title)}</h1>
		{/if}

		<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
			{#if video.detailsPending}
				<Skeleton class="h-11 w-56" />
			{:else}
				<ChannelRow channel={video} />
			{/if}
			<!-- A phone scrolls the labelled actions sideways, edge to edge. -->
			<div
				class="flex flex-wrap items-center gap-2 @max-2xl:-mx-4 @max-2xl:-my-1 @max-2xl:w-[calc(100%+2rem)] @max-2xl:flex-nowrap @max-2xl:overflow-x-auto @max-2xl:px-4 @max-2xl:py-1"
			>
				{#if !video.detailsPending}
					<LikeButton {video} {returnYTDislikes} />
				{/if}
				<ShareMenu {shares} withTimestamp labelled />
				<SaveMenu videoId={video.videoId} />
				<ActionTip label={$_('transcript')}>
					{#snippet trigger({ props })}
						<Button
							{...props}
							variant={showTranscript ? 'default' : 'secondary'}
							size="icon"
							class="@max-2xl:w-auto @max-2xl:gap-1.5 @max-2xl:px-3"
							aria-label={$_('transcript')}
							aria-pressed={showTranscript}
							onclick={onToggleTranscript}
						>
							<FileText />
							<span class="@2xl:hidden">{$_('transcript')}</span>
						</Button>
					{/snippet}
				</ActionTip>
				{#if sleepTimer.available || sleepTimer.remaining > 0}
					<ActionTip label={$_('player.pauseTimer')}>
						{#snippet trigger({ props })}
							<Button
								{...props}
								variant={sleepTimer.remaining > 0 ? 'default' : 'secondary'}
								size={sleepTimer.remaining > 0 ? 'default' : 'icon'}
								class="@max-2xl:w-auto @max-2xl:gap-1.5 @max-2xl:px-3"
								aria-label={$_('player.pauseTimer')}
								aria-haspopup="dialog"
								onclick={() => (sleepOpen = true)}
							>
								<AlarmClock />
								{#if sleepTimer.remaining > 0}
									{humanizeSeconds(sleepTimer.remaining, $locale)}
								{:else}
									<span class="@2xl:hidden">{$_('player.pauseTimer')}</span>
								{/if}
							</Button>
						{/snippet}
					</ActionTip>
				{/if}
				<div class="hidden @4xl:block">
					<ActionTip label={$_('player.theatreMode')}>
						{#snippet trigger({ props })}
							<Button
								{...props}
								variant={$playerTheatreModeIsActive ? 'default' : 'secondary'}
								size="icon"
								aria-label={$_('player.theatreMode')}
								aria-pressed={$playerTheatreModeIsActive}
								onclick={onToggleTheatre}
							>
								<RectangleHorizontal />
							</Button>
						{/snippet}
					</ActionTip>
				</div>
				<DownloadDialog {video} />
				{#if isOwnBackend() !== null}
					<PlayOnTv videoId={video.videoId} {playlistId} {playerElement} />
				{/if}
				{#if $interfaceWatchOnYouTubeButton}
					<ActionTip label={$_('player.watchOnYouTube')}>
						{#snippet trigger({ props })}
							<Button
								{...props}
								variant="secondary"
								size="icon"
								class="@max-2xl:w-auto @max-2xl:gap-1.5 @max-2xl:px-3"
								aria-label={$_('player.watchOnYouTube')}
								onclick={() =>
									window.open(
										`https://www.youtube.com/watch?v=${video.videoId}`,
										'_blank',
										'noopener,noreferrer'
									)}
							>
								<ExternalLink />
								<span class="@2xl:hidden">YouTube</span>
							</Button>
						{/snippet}
					</ActionTip>
				{/if}
			</div>
		</div>

		{#if video.detailsPending}
			<Skeleton class="h-24 w-full" />
		{:else}
			<Description {video} description={content.seekable} {onSeek} />
		{/if}

		{#if content.timestamps.length > 0}
			<Chapters
				timestamps={content.timestamps}
				thumbnails={video.videoThumbnails}
				currentTime={playerCurrentTime}
				{onSeek}
			/>
		{/if}
	</div>

	<!-- Its own grid item: on a tablet in portrait Up next sits between the description and the comments, on a phone after them. -->
	{#if comments || commentsFailed}
		<div
			class={[
				'order-2 flex min-w-0 flex-col px-4 pb-4 @2xl:order-3 @4xl:px-0 @4xl:pb-0',
				split && '@4xl:col-start-1 @4xl:row-start-3'
			]}
		>
			{#if comments}
				<CommentsSection
					{comments}
					videoId={video.videoId}
					sort={commentSort}
					onSort={onSortComments}
					onLoadMore={onLoadMoreComments}
					{onSeek}
				/>
			{:else}
				<Card.Root class="gap-0 py-0">
					<div class="px-4 pt-3 text-sm font-medium first-letter:uppercase">{$_('comments')}</div>
					<LoadError onretry={onRetryComments} />
				</Card.Root>
			{/if}
		</div>
	{/if}

	{#if !$playerIsInWindowFullscreen}
		<div
			class={[
				'order-3 flex min-w-0 flex-col gap-3 px-4 pb-4 @2xl:order-2 @2xl:grid @2xl:grid-cols-2 @2xl:*:not-[a]:col-span-full @4xl:flex @4xl:px-0 @4xl:pb-0',
				split && '@4xl:col-start-2 @4xl:row-span-3 @4xl:row-start-1 @4xl:self-start'
			]}
		>
			{#if showTranscript}
				{#key video.videoId}
					<TranscriptPanel {video} {playerElement} {onSeek} />
				{/key}
			{/if}
			{#key video.videoId}
				<UpNext {video} {playlist} />
			{/key}
			{#if video.detailsPending && !playlist}
				{#each [0, 1, 2, 3, 4, 5] as row (row)}
					<Skeleton class="h-20 w-full" />
				{/each}
			{/if}
		</div>
	{/if}
</div>

{#if sleepTimer.available || sleepTimer.remaining > 0}
	<SleepTimerDialog
		bind:open={sleepOpen}
		showAndroidOptions={sleepTimer.showAndroidOptions}
		videoDuration={video.lengthSeconds}
		pauseTimerRemaining={sleepTimer.remaining}
		addPauseTimer={sleepTimer.add}
		disablePauseTimer={sleepTimer.disable}
	/>
{/if}
