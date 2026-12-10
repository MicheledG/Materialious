<script lang="ts">
	import type { Notification } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { ScrollArea } from '#lib/newui/ui/scroll-area/index.js';
	import * as Sheet from '#lib/newui/ui/sheet/index.js';
	import VideoCard from './VideoCard.svelte';

	interface Props {
		open: boolean;
		onOpenChange: (open: boolean) => void;
		notifications: Notification[];
		onclear: () => void;
	}

	let { open, onOpenChange, notifications, onclear }: Props = $props();
</script>

<Sheet.Root {open} {onOpenChange}>
	<Sheet.Content side="right" class="data-[side=right]:w-full gap-0 sm:max-w-md">
		<Sheet.Header>
			<Sheet.Title class="pe-8">{$_('layout.notifications')}</Sheet.Title>
		</Sheet.Header>
		{#if notifications.length === 0}
			<p class="text-muted-foreground px-4">{$_('layout.noNewNotifications')}</p>
		{:else}
			<ScrollArea class="h-0 flex-1 px-4">
				<!-- Opening a video leaves the panel behind. -->
				<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
				<div class="flex flex-col gap-3 pb-4" onclick={() => onOpenChange(false)}>
					{#each notifications as notification (notification.videoId)}
						<VideoCard video={notification} />
					{/each}
				</div>
			</ScrollArea>
			<Sheet.Footer>
				<Button variant="outline" onclick={onclear}>{$_('layout.clearNotifications')}</Button>
			</Sheet.Footer>
		{/if}
	</Sheet.Content>
</Sheet.Root>
