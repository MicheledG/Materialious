<script lang="ts">
	import { getBestThumbnail, imageHandleCors, proxyGoogleImage } from '#lib/images';
	import type { Image } from '#lib/api/model';
	import * as Avatar from '#lib/newui/ui/avatar/index.js';
	import { channelAvatarUrls } from './channels';
	import { avatarInitial } from './book';

	let {
		label,
		channelId,
		thumbnails,
		size = 'default',
		class: className
	}: {
		label: string;
		/** Looks the avatar up in the cache when `thumbnails` is not at hand. */
		channelId?: string;
		thumbnails?: Image[];
		size?: 'default' | 'sm' | 'lg';
		class?: string;
	} = $props();

	let src = $state('');

	$effect(() => {
		const cached = channelId ? $channelAvatarUrls[channelId] : '';
		const url = thumbnails?.length
			? proxyGoogleImage(getBestThumbnail(thumbnails))
			: cached
				? proxyGoogleImage(cached)
				: '';
		let active = true;
		src = '';
		if (url) {
			imageHandleCors(url)
				.then((resolved) => {
					if (active) src = resolved || '';
				})
				.catch(() => {});
		}
		return () => {
			active = false;
		};
	});
</script>

<Avatar.Root {size} class={className}>
	{#if src}<Avatar.Image {src} alt="" />{/if}
	<Avatar.Fallback>{avatarInitial(label)}</Avatar.Fallback>
</Avatar.Root>
