<script lang="ts">
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import ISO6391 from 'iso-639-1';
	import { _, locale } from '#lib/i18n/index';
	import { languageName } from '#lib/languageNames';
	import { captionRules } from '#lib/store';
	import { normalizeCaptionRules, type CaptionAction } from '#lib/player/captionRules';
	import {
		captionActions,
		changed,
		movedUp,
		withRule,
		withoutRule
	} from '#lib/player/captionRuleEdit';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';

	const rules = $derived(normalizeCaptionRules($captionRules));
	const languages = $derived(
		ISO6391.getAllCodes()
			.map((code) => ({
				label: languageName(code, $locale, ISO6391.getName(code)),
				value: code as string
			}))
			.sort((a, b) => a.label.localeCompare(b.label, $locale))
	);
	const spoken = $derived([{ label: $_('player.captionRuleAny'), value: '*' }, ...languages]);
	const actions = $derived(
		captionActions.map((action) => ({
			value: action,
			label: {
				off: $_('player.captionRuleOff'),
				uploaded: $_('player.captionRuleUploaded'),
				auto: $_('player.captionRuleAuto'),
				translate: $_('player.captionRuleTranslate')
			}[action]
		}))
	);
</script>

{#snippet pick(
	label: string,
	value: string,
	options: { label: string; value: string }[],
	change: (value: string) => void
)}
	<Select.Root
		type="single"
		{value}
		onValueChange={(next) => next && next !== value && change(next)}
	>
		<Select.Trigger aria-label={label} class="w-full min-w-0">
			<span class="truncate">{options.find((option) => option.value === value)?.label ?? ''}</span>
		</Select.Trigger>
		<Select.Content>
			{#each options as option (option.value)}
				<Select.Item value={option.value} label={option.label} />
			{/each}
		</Select.Content>
	</Select.Root>
{/snippet}

<Field.Set data-testid="caption-rules">
	<Field.Legend variant="label">{$_('player.captionRules')}</Field.Legend>
	<div class="flex flex-col gap-3">
		{#each rules.rules as rule, index (index)}
			<div class="flex items-center gap-2">
				<div class="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-3">
					{@render pick($_('player.captionRuleSpoken'), rule.match, spoken, (match) =>
						captionRules.set(changed(rules, index, { match }))
					)}
					{@render pick($_('player.captionRuleAction'), rule.action, actions, (action) =>
						captionRules.set(changed(rules, index, { action: action as CaptionAction }))
					)}
					{#if rule.action !== 'off'}
						{@render pick($_('player.captionRuleLanguage'), rule.lang ?? 'en', languages, (lang) =>
							captionRules.set(changed(rules, index, { lang }))
						)}
					{/if}
				</div>
				<Button
					variant="ghost"
					size="icon-sm"
					aria-label={$_('player.captionRuleUp')}
					disabled={index === 0}
					onclick={() => captionRules.set(movedUp(rules, index))}
				>
					<ArrowUp />
				</Button>
				<Button
					variant="ghost"
					size="icon-sm"
					aria-label={$_('player.captionRuleRemove')}
					onclick={() => captionRules.set(withoutRule(rules, index))}
				>
					<X />
				</Button>
			</div>
		{/each}
		<div>
			<Button variant="outline" size="sm" onclick={() => captionRules.set(withRule(rules))}>
				<Plus />
				{$_('player.captionRuleAdd')}
			</Button>
		</div>
	</div>
</Field.Set>
