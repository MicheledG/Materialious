<script lang="ts">
	import { resolvePath } from '#lib/paths';
	import { cleanNumber } from '#lib/numbers';
	import { _ } from '#lib/i18n/index';
	import type { HashTag } from '#lib/api/model';
	import * as Card from '#lib/newui/ui/card/index.js';

	let { hashtag }: { hashtag: HashTag } = $props();
</script>

<a
	href={resolvePath(hashtag.url)}
	class="block h-full min-w-0 rounded-xl focus-visible:ring-ring/50 focus-visible:ring-[3px]! focus-visible:outline-none"
>
	<Card.Root class="h-full">
		<Card.Header class="gap-1">
			<Card.Title class="truncate">{hashtag.title}</Card.Title>
			<Card.Description class="text-xs">
				{cleanNumber(hashtag.channelCount)}
				{$_('channels')} · {cleanNumber(hashtag.videoCount)}
				{$_('videos')}
			</Card.Description>
		</Card.Header>
	</Card.Root>
</a>
