<script lang="ts">
	import ISO6391 from 'iso-639-1';
	import { _ } from '#lib/i18n/index';
	import { captionRules } from '#lib/store';
	import { normalizeCaptionRules, type CaptionAction } from '#lib/player/captionRules';
	import {
		captionActions,
		changed,
		movedUp,
		withRule,
		withoutRule
	} from '#lib/player/captionRuleEdit';

	const rules = $derived(normalizeCaptionRules($captionRules));
	const languages = ISO6391.getAllCodes().map((code) => ({ code, name: ISO6391.getName(code) }));
	const actionLabel: Record<CaptionAction, string> = $derived({
		off: $_('player.captionRuleOff'),
		uploaded: $_('player.captionRuleUploaded'),
		auto: $_('player.captionRuleAuto'),
		translate: $_('player.captionRuleTranslate')
	});
</script>

<div class="caption-rules" data-testid="caption-rules">
	<h6 class="small">{$_('player.captionRules')}</h6>
	{#each rules.rules as rule, index (index)}
		<div class="caption-rule">
			<div class="field border">
				<select
					aria-label={$_('player.captionRuleSpoken')}
					value={rule.match}
					onchange={(e) =>
						captionRules.set(changed(rules, index, { match: e.currentTarget.value }))}
				>
					<option value="*">{$_('player.captionRuleAny')}</option>
					{#each languages as language (language.code)}
						<option value={language.code}>{language.name}</option>
					{/each}
				</select>
			</div>
			<div class="field border">
				<select
					aria-label={$_('player.captionRuleAction')}
					value={rule.action}
					onchange={(e) =>
						captionRules.set(
							changed(rules, index, { action: e.currentTarget.value as CaptionAction })
						)}
				>
					{#each captionActions as action (action)}
						<option value={action}>{actionLabel[action]}</option>
					{/each}
				</select>
			</div>
			{#if rule.action !== 'off'}
				<div class="field border">
					<select
						aria-label={$_('player.captionRuleLanguage')}
						value={rule.lang}
						onchange={(e) =>
							captionRules.set(changed(rules, index, { lang: e.currentTarget.value }))}
					>
						{#each languages as language (language.code)}
							<option value={language.code}>{language.name}</option>
						{/each}
					</select>
				</div>
			{/if}
			<nav class="no-wrap no-padding">
				<button
					class="circle transparent small"
					aria-label={$_('player.captionRuleUp')}
					disabled={index === 0}
					onclick={() => captionRules.set(movedUp(rules, index))}
				>
					<i>arrow_upward</i>
				</button>
				<button
					class="circle transparent small"
					aria-label={$_('player.captionRuleRemove')}
					onclick={() => captionRules.set(withoutRule(rules, index))}
				>
					<i>close</i>
				</button>
			</nav>
		</div>
	{/each}
	<button class="border small" onclick={() => captionRules.set(withRule(rules))}>
		<i>add</i>
		{$_('player.captionRuleAdd')}
	</button>
</div>

<style>
	.caption-rules {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		margin-block: 0.5rem 1rem;
	}
	.caption-rule {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) auto;
		align-items: center;
		width: 100%;
		margin-bottom: 0.25rem;
	}
	.caption-rule > :global(.field) {
		margin: 0 0.5rem 0 0;
	}
	.caption-rule > nav {
		grid-column: 4;
	}
	@media (max-width: 600px) {
		.caption-rule {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
		}
		.caption-rule > nav {
			grid-column: 3;
			grid-row: 1;
		}
	}
</style>
