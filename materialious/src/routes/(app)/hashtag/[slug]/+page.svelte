<script lang="ts">
	import { getHashtag } from '#lib/api/index';
	import type { Video } from '#lib/api/model';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import { onMount } from 'svelte';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';

	let { data } = $props();

	let currentPage = 1;
	let videos: Video[] = $state([]);

	onMount(() => {
		videos = [...data.hashTagVideos.results];
	});

	async function loadMore(event: InfiniteEvent) {
		let hashtagVideos: Video[];
		try {
			hashtagVideos = (await getHashtag(data.hashtag, currentPage + 1)).results;
		} catch {
			event.detail.error();
			return;
		}
		currentPage++;
		if (hashtagVideos.length === 0) {
			event.detail.complete();
		} else {
			videos = [...videos, ...hashtagVideos];
			event.detail.loaded();
		}
	}
</script>

<ItemsList items={videos} />

<InfiniteLoading on:infinite={loadMore} />
