<script lang="ts">
	import History from '@lucide/svelte/icons/history';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import { getSearchSuggestions } from '#lib/api/index';
	import { _ } from '#lib/i18n/index';
	import { goToSearch } from '#lib/search';
	import {
		interfaceSearchHistoryEnabled,
		interfaceSearchSuggestionsStore,
		searchHistoryStore
	} from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Command from '#lib/newui/ui/command/index.js';

	let {
		onpick,
		initial = '',
		typed = false,
		class: className
	}: { onpick?: () => void; initial?: string; typed?: boolean; class?: string } = $props();

	// svelte-ignore state_referenced_locally
	let query = $state(initial);
	let suggestions = $state<string[]>([]);
	let timer: ReturnType<typeof setTimeout> | undefined;

	function submit(value: string) {
		goToSearch(value);
		onpick?.();
	}

	$effect(() => {
		const text = query.trim();
		clearTimeout(timer);
		if (!$interfaceSearchSuggestionsStore || !text) {
			suggestions = [];
			return;
		}
		timer = setTimeout(async () => {
			try {
				const found = (await getSearchSuggestions(text)).suggestions;
				if (text === query.trim()) suggestions = found.filter((entry) => entry.trim() !== text);
			} catch {
				suggestions = [];
			}
		}, 250);
		return () => clearTimeout(timer);
	});

	const history = $derived($interfaceSearchHistoryEnabled ? $searchHistoryStore : []);
</script>

<Command.Root shouldFilter={false} class={className}>
	<Command.Input
		bind:value={query}
		placeholder={$_('searchPlaceholder')}
		autofocus
		onfocus={(event) => {
			const input = event.currentTarget;
			// What the viewer is typing is continued, not replaced by the next key.
			if (!typed) requestAnimationFrame(() => input.select());
		}}
	/>
	<Command.List>
		{#if query.trim()}
			<Command.Group>
				<Command.Item value={`q:${query}`} onSelect={() => submit(query)}>
					<Search />
					<span class="truncate">{query.trim()}</span>
				</Command.Item>
				{#each suggestions as suggestion (suggestion)}
					<Command.Item value={`s:${suggestion}`} onSelect={() => submit(suggestion)}>
						<Search />
						<span class="truncate">{suggestion}</span>
					</Command.Item>
				{/each}
			</Command.Group>
		{:else}
			<Command.Group>
				{#each history as past (past)}
					<Command.Item value={`h:${past}`} onSelect={() => submit(past)}>
						<History />
						<span class="truncate">{past}</span>
						<Button
							variant="ghost"
							size="icon-sm"
							class="ms-auto"
							aria-label={$_('newUi.remove')}
							onpointerdown={(event) => event.preventDefault()}
							onclick={(event) => {
								event.stopPropagation();
								searchHistoryStore.update((items) => items.filter((item) => item !== past));
							}}
						>
							<X />
						</Button>
					</Command.Item>
				{/each}
			</Command.Group>
		{/if}
	</Command.List>
</Command.Root>
