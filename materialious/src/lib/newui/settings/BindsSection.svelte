<script lang="ts">
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import X from '@lucide/svelte/icons/x';
	import { _ } from '#lib/i18n/index';
	import { keybindStore, defaultKeybinds, type Keybinds } from '#lib/store';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';

	let binds = $state<Keybinds>({ ...$keybindStore });
	let recording: keyof Keybinds | null = $state(null);

	function onKeyDown(event: KeyboardEvent) {
		if (!recording) return;

		event.preventDefault();
		event.stopPropagation();

		const key = event.key;
		if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return;

		const parts: string[] = [];
		if (event.ctrlKey) parts.push('ctrl');
		if (event.altKey) parts.push('alt');
		if (event.shiftKey) parts.push('shift');
		if (event.metaKey) parts.push('command');

		const mapped = key === ' ' ? 'space' : key.toLowerCase().replace(/^arrow/, '');
		parts.push(mapped);

		binds[recording] = parts.join('+');
		keybindStore.set({ ...binds });
		recording = null;
	}

	function resetSingle(action: keyof Keybinds) {
		binds[action] = defaultKeybinds[action];
		keybindStore.set({ ...binds });
		recording = null;
	}

	function resetDefaults() {
		binds = { ...defaultKeybinds };
		keybindStore.set({ ...defaultKeybinds });
	}

	const actions = $derived<{ key: keyof Keybinds; label: string }[]>([
		{ key: 'togglePlay', label: $_('layout.binds.togglePlay') },
		{ key: 'skipSponsor', label: $_('layout.binds.skipSponsor') },
		{ key: 'toggleSubtitles', label: $_('layout.binds.toggleSubtitles') },
		{ key: 'toggleFullscreen', label: $_('layout.binds.toggleFullscreen') },
		{ key: 'volumeUp', label: $_('layout.binds.volumeUp') },
		{ key: 'volumeDown', label: $_('layout.binds.volumeDown') },
		{ key: 'speedDown', label: $_('layout.binds.speedDown') },
		{ key: 'speedUp', label: $_('layout.binds.speedUp') },
		{ key: 'frameBack', label: $_('layout.binds.frameBack') },
		{ key: 'frameForward', label: $_('layout.binds.frameForward') },
		{ key: 'seekBack', label: $_('layout.binds.seekBack') },
		{ key: 'seekForward', label: $_('layout.binds.seekForward') },
		{ key: 'chapterBack', label: $_('layout.binds.chapterBack') },
		{ key: 'chapterForward', label: $_('layout.binds.chapterForward') },
		{ key: 'search', label: $_('layout.binds.search') },
		{ key: 'pageBack', label: $_('layout.binds.pageBack') },
		{ key: 'pageForward', label: $_('layout.binds.pageForward') },
		{ key: 'closePlayer', label: $_('layout.binds.closePlayer') },
		{ key: 'tab1', label: $_('layout.binds.tab1') },
		{ key: 'tab2', label: $_('layout.binds.tab2') },
		{ key: 'tab3', label: $_('layout.binds.tab3') },
		{ key: 'tab4', label: $_('layout.binds.tab4') }
	]);
</script>

<svelte:window onkeydowncapture={onKeyDown} />

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Field.Group>
		{#each actions as { key, label } (key)}
			<Field.Field orientation="horizontal" class="flex-wrap">
				<Field.Label class="min-w-40">{label}</Field.Label>
				<div class="flex items-center gap-2">
					{#if recording === key}
						<Button
							variant="ghost"
							size="icon"
							aria-label={$_('layout.binds.reset')}
							onclick={() => resetSingle(key)}
						>
							<X />
						</Button>
					{/if}
					<Button
						variant={recording === key ? 'default' : 'outline'}
						class="min-w-36 justify-center"
						onclick={() => (recording = key)}
					>
						{recording === key ? $_('layout.binds.clickToSet') : binds[key]}
					</Button>
				</div>
			</Field.Field>
		{/each}
	</Field.Group>

	<div>
		<Button variant="secondary" class="h-auto max-w-full whitespace-normal" onclick={resetDefaults}>
			<RotateCcw />
			{$_('layout.binds.reset')}
		</Button>
	</div>
</div>
