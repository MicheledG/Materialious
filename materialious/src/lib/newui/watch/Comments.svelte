<script lang="ts">
	import ArrowDownUp from '@lucide/svelte/icons/arrow-down-up';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import type { Comments } from '#lib/api/model';
	import { _, locale } from '#lib/i18n/index';
	import { numberWithCommas } from '#lib/numbers';
	import { interfaceAutoExpandComments } from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import * as Collapsible from '#lib/newui/ui/collapsible/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import { inview } from '#lib/newui/inview';
	import LoadError from '#lib/newui/LoadError.svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import ChannelAvatar from '../ChannelAvatar.svelte';
	import CommentRow from './CommentRow.svelte';

	let {
		comments,
		videoId,
		sort,
		onSort,
		onLoadMore,
		onSeek
	}: {
		comments: Comments;
		videoId: string;
		sort: 'top' | 'new';
		onSort: (sort: 'top' | 'new') => void;
		onLoadMore: () => void | Promise<void>;
		onSeek: (time: number) => void;
	} = $props();

	// A phone starts with the one line, so what follows stays in reach.
	const compact = new MediaQuery('max-width: 47.99rem');
	let open = $state(!compact.current && $interfaceAutoExpandComments);
	const top = $derived(comments.comments[0]);
	let loadingMore = false;
	let failed = $state(false);
	async function loadMore() {
		if (loadingMore) return;
		loadingMore = true;
		failed = false;
		try {
			await onLoadMore();
		} catch {
			failed = true;
		} finally {
			loadingMore = false;
		}
	}
	const empty = $derived(comments.comments.length === 0);
</script>

{#if empty}
	<Card.Root class="gap-0 py-0">
		<div class="px-4 py-3 text-sm font-medium">0 {$_('comments')}</div>
	</Card.Root>
{:else}
	<Collapsible.Root bind:open>
		<Card.Root class="gap-0 py-0">
			<Collapsible.Trigger
				class="flex w-full items-center justify-between gap-2 px-4 py-3 text-start text-sm font-medium"
			>
				<span class="flex min-w-0 flex-1 flex-col gap-2">
					<span>{numberWithCommas(comments.commentCount, $locale)} {$_('comments')}</span>
					{#if compact.current && !open}
						<span class="flex min-w-0 items-center gap-2 font-normal">
							<ChannelAvatar label={top.author} thumbnails={top.authorThumbnails} size="sm" />
							<span class="truncate">{top.content}</span>
						</span>
					{/if}
				</span>
				<ChevronDown class={['size-4 shrink-0 transition-transform', open && 'rotate-180']} />
			</Collapsible.Trigger>
			<Collapsible.Content>
				<div class="flex flex-col gap-4 px-4 pb-4">
					<div>
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="secondary" size="sm">
										<ArrowDownUp />
										{$_('commentSortBy')}: {sort === 'top'
											? $_('commentSortTop')
											: $_('commentSortNewest')}
									</Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="start">
								<DropdownMenu.RadioGroup
									value={sort}
									onValueChange={(v) => onSort(v as 'top' | 'new')}
								>
									<DropdownMenu.RadioItem value="top">{$_('commentSortTop')}</DropdownMenu.RadioItem
									>
									<DropdownMenu.RadioItem value="new">
										{$_('commentSortNewest')}
									</DropdownMenu.RadioItem>
								</DropdownMenu.RadioGroup>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</div>
					<div class="flex flex-col gap-4">
						{#each comments.comments as comment (comment)}
							<CommentRow {comment} {videoId} onTimestampClick={onSeek} />
						{/each}
					</div>
					{#if failed}
						<LoadError onretry={loadMore} />
					{:else if comments.continuation || comments.getContinuation}
						{#key comments.comments.length}
							<div class="flex justify-center py-4" use:inview={loadMore}><Spinner /></div>
						{/key}
					{/if}
				</div>
			</Collapsible.Content>
		</Card.Root>
	</Collapsible.Root>
{/if}
