<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import Upload from '@lucide/svelte/icons/upload';
	import X from '@lucide/svelte/icons/x';
	import { addToast } from '#lib/components/Toast.svelte';
	import { activeGroups, activePhrases, discoveryOf } from '#lib/feed/engine/profile';
	import type { TakeoutSeed } from '#lib/feed/engine/takeout';
	import { changeDiscovery, topicPref, unhideAllChannels } from '#lib/feed/feedActions';
	import { feedProfileStore, resetProfile } from '#lib/feed/profileStore';
	import { applySeed, readTakeout, summarize, type ImportSummary } from '#lib/feed/takeoutImport';
	import { _ } from '#lib/i18n/index';
	import * as AlertDialog from '#lib/newui/ui/alert-dialog/index.js';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Slider } from '#lib/newui/ui/slider/index.js';
	import GroupEditor from '../GroupEditor.svelte';

	const discovery = $derived(discoveryOf($feedProfileStore));
	const follow = $derived(activePhrases($feedProfileStore, 'follow'));
	const block = $derived(activePhrases($feedProfileStore, 'block'));
	const groups = $derived(activeGroups($feedProfileStore));
	const hiddenChannels = $derived(
		Object.keys($feedProfileStore.prefs.hiddenChannels).filter(
			(id) => $feedProfileStore.prefs.hiddenChannels[id][0]
		)
	);

	let followInput = $state('');
	let blockInput = $state('');
	let editing = $state<string | undefined>();
	let editorOpen = $state(false);
	let fileInput = $state<HTMLInputElement>();
	let importing = $state(false);
	let importError = $state('');
	let seed = $state<TakeoutSeed | undefined>();
	let summary = $state<ImportSummary | undefined>();
	let confirmReset = $state(false);

	function add(kind: 'follow' | 'block', event: Event) {
		event.preventDefault();
		const text = kind === 'follow' ? followInput : blockInput;
		if (!text.trim()) return;
		topicPref(kind, text, true);
		if (kind === 'follow') followInput = '';
		else blockInput = '';
	}

	function openEditor(id?: string) {
		editing = id;
		editorOpen = true;
	}

	async function pick(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = [...(input.files ?? [])];
		input.value = '';
		if (files.length === 0) return;
		importing = true;
		importError = '';
		seed = undefined;
		summary = undefined;
		try {
			seed = await readTakeout(files);
			summary = summarize(seed);
		} catch (error) {
			importError = error instanceof Error ? error.message : String(error);
		} finally {
			importing = false;
		}
	}

	function apply() {
		if (!seed) return;
		applySeed(seed);
		seed = undefined;
		addToast({ data: { text: $_('newUi.feedSettings.imported'), icon: 'done' } });
	}
</script>

{#snippet phrases(kind: 'follow' | 'block', list: string[])}
	<Field.Field>
		<Field.Label for={`feed-${kind}`}>{$_(`newUi.feedSettings.${kind}`)}</Field.Label>
		<div class="flex flex-wrap gap-2">
			{#each list as phrase (phrase)}
				<Badge variant="secondary" class="h-8 gap-1 ps-3 pe-1 text-sm">
					{phrase}
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label={`${$_('newUi.remove')}: ${phrase}`}
						onclick={() => topicPref(kind, phrase, false)}
					>
						<X />
					</Button>
				</Badge>
			{/each}
		</div>
		<form class="flex gap-2" onsubmit={(event) => add(kind, event)}>
			<Input
				id={`feed-${kind}`}
				class="min-w-0 flex-1"
				placeholder={$_('newUi.feedSettings.topic')}
				value={kind === 'follow' ? followInput : blockInput}
				oninput={(event) => {
					const value = (event.currentTarget as HTMLInputElement).value;
					if (kind === 'follow') followInput = value;
					else blockInput = value;
				}}
			/>
			<Button type="submit" size="icon" aria-label={$_('newUi.add')}><Plus /></Button>
		</form>
	</Field.Field>
{/snippet}

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Field.Group>
		<Field.Field>
			<Field.Label for="feed-discovery">
				{$_('newUi.feedSettings.discovery')}: {discovery}
			</Field.Label>
			<Slider
				id="feed-discovery"
				type="single"
				min={0}
				max={100}
				step={5}
				value={discovery}
				onValueChange={(value: number) => changeDiscovery(value)}
			/>
		</Field.Field>

		{@render phrases('follow', follow)}
		{@render phrases('block', block)}

		<Field.Field>
			<Field.Label>{$_('newUi.feedSettings.groups')}</Field.Label>
			<div class="flex flex-wrap gap-2">
				{#each groups as group (group.id)}
					<Button variant="outline" onclick={() => openEditor(group.id)}>{group.name}</Button>
				{/each}
				<Button variant="outline" onclick={() => openEditor()}>
					<Plus />
					{$_('newUi.home.newGroup')}
				</Button>
			</div>
		</Field.Field>

		<Button
			variant="outline"
			class="self-start"
			disabled={hiddenChannels.length === 0}
			onclick={() => {
				unhideAllChannels(hiddenChannels);
				addToast({ data: { text: $_('newUi.home.hiddenChannelsReset'), icon: 'done' } });
			}}
		>
			{$_('newUi.home.resetHiddenChannels')}{hiddenChannels.length > 0
				? ` (${hiddenChannels.length})`
				: ''}
		</Button>

		<Field.Field>
			<input
				bind:this={fileInput}
				id="feed-takeout"
				type="file"
				multiple
				accept=".zip,.json,.html,.htm,.csv"
				class="hidden"
				onchange={pick}
			/>
			<Button
				variant="outline"
				class="w-fit!"
				disabled={importing}
				onclick={() => fileInput?.click()}
			>
				<Upload />
				{importing ? $_('newUi.feedSettings.reading') : $_('newUi.feedSettings.takeout')}
			</Button>
			{#if importError}<Field.Error>{importError}</Field.Error>{/if}
			{#if summary}
				<p class="text-muted-foreground text-sm" data-testid="takeout-summary">
					{[
						$_('newUi.feedSettings.sumVideos', { count: summary.videos }),
						$_('newUi.feedSettings.sumChannels', { count: summary.channels }),
						$_('newUi.feedSettings.sumSubscriptions', { count: summary.subscriptions })
					].join(' · ')}
				</p>
				{#if seed}
					<Button class="w-fit!" onclick={apply}>{$_('newUi.feedSettings.apply')}</Button>
				{/if}
			{/if}
		</Field.Field>

		<Button variant="destructive" class="self-start" onclick={() => (confirmReset = true)}>
			{$_('newUi.feedSettings.reset')}
		</Button>
	</Field.Group>
</div>

<GroupEditor bind:open={editorOpen} groupId={editing} />

<AlertDialog.Root bind:open={confirmReset}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{$_('newUi.feedSettings.reset')}</AlertDialog.Title>
			<AlertDialog.Description>{$_('newUi.feedSettings.resetBody')}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{$_('cancel')}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={() => void resetProfile()}>
				{$_('newUi.feedSettings.reset')}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
