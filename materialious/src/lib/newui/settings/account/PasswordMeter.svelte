<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { passwordScore } from '#lib/passwordScore';
	import { Progress } from '#lib/newui/ui/progress/index.js';

	// The same zxcvbn scoring as PasswordStrength.svelte, drawn as a stock Progress.
	const labels = ['veryWeak', 'weak', 'fair', 'strong', 'veryStrong'];

	let { password }: { password: string } = $props();

	let score = $state<number | null>(null);
	$effect(() => {
		const value = password;
		if (!value) {
			score = null;
			return;
		}
		let current = true;
		void passwordScore(value).then((result) => {
			if (current) score = result;
		});
		return () => (current = false);
	});
</script>

{#if score !== null}
	<div class="flex items-center gap-3">
		<Progress value={(score + 1) * 20} aria-label={$_(labels[score])} />
		<span class="text-muted-foreground w-24 shrink-0 text-right text-xs">{$_(labels[score])}</span>
	</div>
{/if}
