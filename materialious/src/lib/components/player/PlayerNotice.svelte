<script lang="ts">
	import { playerNotice, skipOffer } from '#lib/player/playerNotice';

	// `raised` lifts both above the control bar while it is showing.
	let { raised = false }: { raised?: boolean } = $props();

	// The player's own taps (play, pause, controls) must not see a press on these.
	const stop = (event: Event) => event.stopPropagation();
</script>

{#if $playerNotice}
	{#key $playerNotice.id}
		<div
			class="player-notice"
			class:raised
			role="status"
			data-player-notice
			onclick={stop}
			onpointerdown={stop}
			ontouchstart={stop}
			onkeydown={stop}
		>
			<span class="player-notice-text">{$playerNotice.text}</span>
			{#if $playerNotice.action}
				{@const action = $playerNotice.action}
				<button type="button" class="player-notice-action" onclick={() => action.run()}>
					{action.text}
				</button>
			{/if}
		</div>
	{/key}
{/if}

{#if $skipOffer}
	{@const offer = $skipOffer}
	<button
		type="button"
		class="player-skip"
		class:raised
		data-player-skip
		onclick={(event) => {
			event.stopPropagation();
			offer.run();
		}}
		onpointerdown={stop}
		ontouchstart={stop}
		onkeydown={stop}
	>
		{offer.label}
	</button>
{/if}

<style>
	/* Plain properties only: the TV browser is Chromium 69 (no gap on flex, no inset). */
	.player-notice,
	.player-skip {
		position: absolute;
		bottom: 12px;
		z-index: 30;
		box-sizing: border-box;
		min-height: 48px;
		background: var(--inverse-surface, #313033);
		color: var(--inverse-on-surface, #f4eff4);
		font-size: 0.9375rem;
		line-height: 1.3;
		border-radius: 8px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
	}

	.player-notice {
		left: 12px;
		max-width: calc(100% - 24px);
		display: flex;
		align-items: center;
		padding: 0 4px 0 16px;
		-webkit-animation: player-notice-in 0.18s ease-out;
		animation: player-notice-in 0.18s ease-out;
	}

	.player-notice-text {
		padding: 8px 0;
	}

	.player-notice-action {
		margin-left: 8px;
		min-height: 48px;
		padding: 0 12px;
		border: 0;
		background: transparent;
		color: var(--inverse-primary, #cfbcff);
		font: inherit;
		font-weight: 600;
		text-transform: none;
		cursor: pointer;
	}

	.player-skip {
		right: 12px;
		/* The page's own buttons have a fixed height, which would squeeze a label on two lines. */
		height: auto;
		padding: 8px 20px;
		border: 0;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
		-webkit-animation: player-notice-in 0.18s ease-out;
		animation: player-notice-in 0.18s ease-out;
	}

	/* Above the control bar on a wide player; on a phone the bar fills the player, so the notice
	   stays at the bottom edge and the bar is normally hidden while a video plays. */
	@media (min-width: 641px) {
		.raised {
			bottom: 96px;
		}
	}

	.player-skip:focus-visible,
	.player-notice-action:focus-visible {
		outline: 2px solid var(--inverse-primary, #cfbcff);
		outline-offset: -2px;
	}

	@-webkit-keyframes player-notice-in {
		from {
			opacity: 0;
		}
	}

	@keyframes player-notice-in {
		from {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.player-notice,
		.player-skip {
			-webkit-animation: none;
			animation: none;
		}
	}
</style>
