<script lang="ts">
	import { resolve } from '$app/paths';
	import { getBestLandscapeThumbnail, imageHandleCors } from '#lib/images';
	import { _ } from '#lib/i18n/index';
	import { cleanNumber } from '#lib/numbers';
	import { shelvedShorts } from '#lib/shorts/store';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import { isAndroidTv } from '#lib/utils';
</script>

{#if $shelvedShorts.length > 0 && !isAndroidTv()}
	<section class="shorts-shelf">
		<h6 class="small-margin"><i>smart_display</i> {$_('shorts.title')}</h6>
		<div class="shorts-row">
			{#each $shelvedShorts as short (short.videoId)}
				{@const video = short as ThumbnailVideo}
				<a href="{resolve('/(app)/shorts')}?v={video.videoId}" class="shorts-card">
					<div class="shorts-cover secondary-container">
						{#await imageHandleCors('thumbnail' in video ? video.thumbnail : getBestLandscapeThumbnail(video.videoThumbnails)) then source}
							{#if source}<img src={source} alt="" loading="lazy" />{/if}
						{/await}
					</div>
					<span class="shorts-title bold">{video.title}</span>
					{#if 'viewCountText' in video && video.viewCountText}
						<span class="shorts-views small-text">{video.viewCountText}</span>
					{:else if 'viewCount' in video && video.viewCount !== undefined}
						<span class="shorts-views small-text">{cleanNumber(video.viewCount)}</span>
					{/if}
				</a>
			{/each}
		</div>
	</section>
{/if}

<style>
	.shorts-shelf {
		margin-bottom: 1rem;
	}

	.shorts-row {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		overflow-x: auto;
		padding-bottom: 0.5rem;
		scrollbar-width: none;
	}

	.shorts-card {
		display: flex;
		flex: none;
		flex-direction: column;
		align-items: stretch;
		justify-content: flex-start;
		gap: 0.25rem;
		text-align: start;
		width: 9rem;
		min-width: 0;
	}

	.shorts-cover {
		position: relative;
		overflow: hidden;
		aspect-ratio: 9 / 16;
		border-radius: 0.75rem;
	}

	.shorts-cover img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.shorts-title {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		font-size: 0.875rem;
		line-height: 1.25;
	}

	.shorts-views {
		opacity: 0.7;
	}
</style>
