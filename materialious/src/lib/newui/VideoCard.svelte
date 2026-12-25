<script lang="ts">
	import { resolve } from '$app/paths';
	import { queueGetWatchHistory } from '#lib/api/historyPool';
	import { authTokenStore } from '#lib/store';
	import { resolveWatchHref } from '#lib/paths';
	import { getBestLandscapeThumbnail, imageHandleCors } from '#lib/images';
	import { cleanNumber, videoLength } from '#lib/numbers';
	import { relativeTimestamp } from '#lib/time';
	import { _ } from '#lib/i18n/index';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import { Checkbox } from '#lib/newui/ui/checkbox/index.js';
	import { Progress } from '#lib/newui/ui/progress/index.js';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import ChannelAvatar from './ChannelAvatar.svelte';
	import VideoMenu from './VideoMenu.svelte';
	import { impression } from '#lib/feed/impression';
	import { noteClick } from '#lib/feed/feedActions';
	import type { HomeCardActions } from '#lib/feed/homeCard';
	import { channelAvatarUrls } from './channels';

	let {
		video,
		playlistId = '',
		selecting = false,
		selected = false,
		horizontal = false,
		compact = false,
		small = false,
		upright = false,
		shortsOf = '',
		onopen,
		onselect,
		onremove,
		home
	}: {
		video: ThumbnailVideo;
		playlistId?: string;
		selecting?: boolean;
		selected?: boolean;
		/** Thumbnail beside the text from 40rem up, as in YouTube's result list. */
		horizontal?: boolean;
		/** A short row with a small thumbnail, as a phone lists history in YouTube. */
		compact?: boolean;
		/** A shelf's narrow card: no avatar, no menu. */
		small?: boolean;
		/** A Short among Shorts: a 9:16 cover, no channel. */
		upright?: boolean;
		/** The channel whose Shorts the pager goes on through; without one the card opens the watch page. */
		shortsOf?: string;
		onopen?: () => void;
		onselect?: () => void;
		/** Adds Remove to the card's menu. */
		onremove?: () => void | Promise<void>;
		/** Home: the recommendation actions, and the signals the card sends. */
		home?: HomeCardActions;
	} = $props();

	const href = $derived(
		shortsOf
			? `${resolve('/(app)/shorts')}?v=${encodeURIComponent(video.videoId)}&channel=${encodeURIComponent(shortsOf)}`
			: resolveWatchHref(video.videoId, playlistId)
	);
	const cover = $derived(
		'thumbnail' in video ? video.thumbnail : getBestLandscapeThumbnail(video.videoThumbnails)
	);
	const live = $derived('liveNow' in video && video.liveNow === true);
	const views = $derived(
		'viewCountText' in video && video.viewCountText
			? video.viewCountText
			: 'viewCount' in video && video.viewCount !== undefined
				? cleanNumber(video.viewCount)
				: ''
	);
	const published = $derived(
		'published' in video && video.published
			? relativeTimestamp(
					typeof video.published === 'string'
						? new Date(video.published).getTime()
						: video.published * 1000,
					false
				)
			: ''
	);
	const description = $derived(
		'description' in video && typeof video.description === 'string' ? video.description : ''
	);
	// Only a channel whose avatar is known gets one: a feed item carries none, and a
	// letter on every card would be noise.
	const avatarThumbnails = $derived(
		'authorThumbnails' in video &&
			Array.isArray(video.authorThumbnails) &&
			video.authorThumbnails.length
			? video.authorThumbnails
			: undefined
	);
	const showAvatar = $derived(
		!horizontal &&
			!compact &&
			!upright &&
			(!!avatarThumbnails ||
				('authorId' in video && !!video.authorId && !!$channelAvatarUrls[video.authorId]))
	);
	const meta = $derived([views, published].filter(Boolean).join(' · '));
	// Where this video was left, from the watch history (feed items carry none).
	let savedProgress = $state(0);
	$effect(() => {
		const id = video.videoId;
		void $authTokenStore;
		let current = true;
		savedProgress = 0;
		queueGetWatchHistory(id).then((entry) => {
			if (current) savedProgress = entry?.progress ?? 0;
		});
		return () => {
			current = false;
		};
	});
	const watched = $derived.by(() => {
		const length = 'lengthSeconds' in video ? video.lengthSeconds : 0;
		const seconds = 'progress' in video ? video.progress : savedProgress;
		return length && seconds > 0 ? Math.min(100, Math.round((seconds / length) * 100)) : 0;
	});
</script>

<div
	class="relative h-full min-w-0"
	use:impression={{
		videoId: home ? video.videoId : '',
		channelId: ('authorId' in video && video.authorId) || ''
	}}
>
	<a
		{href}
		class="block h-full rounded-xl focus-visible:ring-ring/50 focus-visible:ring-[3px]! focus-visible:outline-none"
		onclick={(event) => {
			if (home && 'authorId' in video && !selecting) noteClick(video.authorId ?? '');
			if (!selecting) {
				onopen?.();
				return;
			}
			event.preventDefault();
			onselect?.();
		}}
	>
		<Card.Root
			class={[
				'h-full gap-0 overflow-hidden py-0',
				horizontal && 'sm:flex-row',
				compact && 'flex-row items-start bg-transparent shadow-none ring-0',
				selected && 'ring-primary ring-2'
			]}
		>
			<div
				class={[
					'relative',
					upright ? 'aspect-[9/16]' : 'aspect-video',
					compact ? 'w-[160px] max-w-[42%] shrink-0 overflow-hidden rounded-lg' : 'w-full',
					horizontal && 'sm:w-72 sm:shrink-0'
				]}
			>
				{#await imageHandleCors(cover) then source}
					{#if source}
						<img src={source} alt="" loading="lazy" class="size-full object-cover" />
					{/if}
				{/await}
				{#if live}
					<Badge variant="destructive" class="absolute right-2 bottom-2"
						>{$_('newUi.chips.live')}</Badge
					>
				{:else if 'lengthSeconds' in video && video.lengthSeconds}
					<Badge variant="secondary" class="absolute right-2 bottom-2">
						{videoLength(video.lengthSeconds)}
					</Badge>
				{/if}
				{#if watched > 0}
					<Progress
						value={watched}
						class="absolute inset-x-0 bottom-0 h-1 rounded-none *:data-[slot=progress-indicator]:bg-destructive"
					/>
				{/if}
			</div>
			<Card.Header
				class={[
					'gap-1 py-3 ps-3',
					small ? 'pe-3' : 'pe-9',
					horizontal && 'content-start sm:flex-1',
					compact && 'min-w-0 flex-1 content-start py-0 pe-[44px] break-words'
				]}
			>
				<div class="flex min-w-0 gap-3">
					{#if showAvatar && !small}
						<ChannelAvatar
							label={video.author}
							channelId={'authorId' in video ? video.authorId : undefined}
							thumbnails={avatarThumbnails}
							size="sm"
							class="mt-0.5 shrink-0"
						/>
					{/if}
					<div class="flex min-w-0 flex-col gap-1">
						<Card.Title class="line-clamp-2 text-sm leading-snug">{video.title}</Card.Title>
						{#if !upright}
							<Card.Description class="truncate text-xs">{video.author}</Card.Description>
						{/if}
						{#if meta}<Card.Description class="truncate text-xs">{meta}</Card.Description>{/if}
					</div>
				</div>
				{#if horizontal && description}
					<Card.Description class="mt-1 line-clamp-2 hidden text-xs sm:block"
						>{description}</Card.Description
					>
				{/if}
			</Card.Header>
		</Card.Root>
	</a>
	{#if !selecting && !small}
		<VideoMenu
			videoId={video.videoId}
			authorId={'authorId' in video ? video.authorId : undefined}
			author={video.author}
			title={video.title}
			home={home ? { video, actions: home } : undefined}
			{onremove}
			class={compact ? 'absolute top-0 right-1' : 'absolute right-1 bottom-1'}
		/>
	{/if}
	{#if selecting}
		<Checkbox
			checked={selected}
			onCheckedChange={() => onselect?.()}
			aria-label={video.title}
			class="bg-background absolute top-2 left-2"
		/>
	{/if}
</div>
