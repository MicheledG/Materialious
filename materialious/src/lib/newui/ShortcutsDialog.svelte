<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { keybindStore } from '#lib/store';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import { keyParts, shortcutGroups } from './shortcutList';
	import { shortcutsOpen } from './shortcutsState';

	const groups = $derived(shortcutGroups($keybindStore));
</script>

<Dialog.Root bind:open={$shortcutsOpen}>
	<Dialog.Content class="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
		<Dialog.Header>
			<Dialog.Title>{$_('newUi.shortcuts.title')}</Dialog.Title>
		</Dialog.Header>
		<div data-slot="shortcuts" class="gap-6 sm:columns-2">
			{#each groups as group (group.id)}
				<section class="mb-6 flex break-inside-avoid flex-col gap-1">
					<h3 class="text-muted-foreground text-xs font-medium uppercase">
						{$_(`newUi.shortcuts.${group.id}`)}
					</h3>
					<dl class="flex flex-col">
						{#each group.rows as row (row.label)}
							<div class="flex items-center justify-between gap-4 py-1.5">
								<dt class="text-sm">{$_(row.label)}</dt>
								<dd class="flex shrink-0 items-center gap-1.5">
									{#each row.keys as combo, index (combo)}
										{#if index > 0}<span class="text-muted-foreground text-xs">/</span>{/if}
										<span class="flex items-center gap-0.5">
											{#each keyParts(combo) as cap, capIndex (capIndex)}
												<kbd
													class="bg-muted text-muted-foreground pointer-events-none inline-flex h-6 min-w-6 items-center justify-center rounded-sm px-1.5 font-sans text-xs font-medium select-none"
													>{cap}</kbd
												>
											{/each}
										</span>
									{/each}
								</dd>
							</div>
						{/each}
					</dl>
				</section>
			{/each}
		</div>
	</Dialog.Content>
</Dialog.Root>
