<script lang="ts">
	import type { VideoBase, VideoPlay } from '#lib/api/model';
	import Thumbnail from '#lib/components/thumbnail/VideoThumbnail.svelte';
	import { isItemFiltered } from '#lib/filtering/index';
	import { _ } from '#lib/i18n/index';
	import { RELATED_PAGE_SIZE, appendNew, fetchMoreRelated, hasMoreRelated } from '#lib/related';
	import { filterContentListStore } from '#lib/store';

	let { video }: { video: VideoPlay } = $props();

	let visible = $state(RELATED_PAGE_SIZE);
	let extra = $state.raw<VideoBase[]>([]);
	let exhausted = $state(false);
	let loading = $state(false);

	const all = $derived.by(() => {
		void $filterContentListStore;
		return [...video.recommendedVideos, ...extra].filter((item) => !isItemFiltered(item));
	});
	const shown = $derived(all.slice(0, visible));
	const canFetch = $derived(!!video.ytjs);

	async function showMore() {
		visible += RELATED_PAGE_SIZE;
		if (visible < all.length || exhausted || !canFetch || loading) return;
		loading = true;
		try {
			const added = appendNew(
				[...video.recommendedVideos, ...extra],
				await fetchMoreRelated(video)
			);
			if (added.length === 0) exhausted = true;
			else extra = [...extra, ...added];
		} finally {
			loading = false;
		}
	}
</script>

{#each shown as recommendedVideo (recommendedVideo.videoId)}
	<article class="no-padding border">
		<Thumbnail video={recommendedVideo} sideways={true} />
	</article>
{/each}
{#if hasMoreRelated(all.length, visible, canFetch, exhausted)}
	<button class="border responsive" disabled={loading} onclick={showMore}>
		{#if loading}
			<progress class="circle small"></progress>
		{/if}
		{$_('showMore')}
	</button>
{/if}
