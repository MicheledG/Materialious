<script lang="ts">
	import { ZxcvbnFactory } from '@zxcvbn-ts/core';
	import { dictionary as commonDictionary, adjacencyGraphs } from '@zxcvbn-ts/language-common';
	import { dictionary as enDictionary, translations } from '@zxcvbn-ts/language-en';
	import { _ } from '#lib/i18n/index';
	import { Progress } from '#lib/newui/ui/progress/index.js';

	// The same zxcvbn scoring as PasswordStrength.svelte, drawn as a stock Progress.
	const zxcvbn = new ZxcvbnFactory({
		dictionary: { ...commonDictionary, ...enDictionary },
		graphs: adjacencyGraphs,
		translations
	});
	const labels = ['veryWeak', 'weak', 'fair', 'strong', 'veryStrong'];

	let { password }: { password: string } = $props();

	const score = $derived(password ? zxcvbn.check(password).score : null);
</script>

{#if score !== null}
	<div class="flex items-center gap-3">
		<Progress value={(score + 1) * 20} aria-label={$_(labels[score])} />
		<span class="text-muted-foreground w-24 shrink-0 text-right text-xs">{$_(labels[score])}</span>
	</div>
{/if}
