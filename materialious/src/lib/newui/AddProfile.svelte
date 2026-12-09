<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import QuickConnectDisplay from '#lib/components/QuickConnectDisplay.svelte';
	import type { QuickConnectCredentials } from '#lib/api/backend/quickconnect';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import * as InputOTP from '#lib/newui/ui/input-otp/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import * as Tabs from '#lib/newui/ui/tabs/index.js';

	interface Props {
		tab: 'code' | 'password';
		/** The server can pair by code; without it only the password form shows. */
		codeAvailable: boolean;
		ontab: (tab: 'code' | 'password') => void;
		username: string;
		password: string;
		twoFactorRequired: boolean;
		twoFactorToken: string;
		needToRegister: boolean;
		registrationAllowed: boolean;
		/** A message for the form, or empty. */
		error: string;
		/** The sign-in cannot be sent yet (captcha unsolved). */
		blocked: boolean;
		solving: boolean;
		canCancel: boolean;
		onsubmit: (event: Event) => void;
		oncancel: () => void;
		ontoggleRegister: () => void;
		oncancelTwoFactor: () => void;
		onconnected: (credentials: QuickConnectCredentials) => void;
	}

	let {
		tab,
		codeAvailable,
		ontab,
		username = $bindable(),
		password = $bindable(),
		twoFactorRequired,
		twoFactorToken = $bindable(),
		needToRegister,
		registrationAllowed,
		error,
		blocked,
		solving,
		canCancel,
		onsubmit,
		oncancel,
		ontoggleRegister,
		oncancelTwoFactor,
		onconnected
	}: Props = $props();
</script>

<div data-slot="add-profile" class="mx-auto flex w-full max-w-md p-4">
	<Card.Root class="w-full">
		<Card.Header>
			<Card.Title>{$_('newUi.addProfile')}</Card.Title>
		</Card.Header>
		<Card.Content>
			<Tabs.Root value={tab} onValueChange={(value) => ontab(value as 'code' | 'password')}>
				{#if codeAvailable}
					<Tabs.List class="group-data-horizontal/tabs:h-auto w-full flex-wrap">
						<Tabs.Trigger value="code" class="h-auto min-w-fit py-1">{$_('newUi.code')}</Tabs.Trigger>
						<Tabs.Trigger value="password" class="h-auto min-w-fit py-1">{$_('newUi.password')}</Tabs.Trigger>
					</Tabs.List>
				{/if}

				<Tabs.Content value="code" class="pt-4">
					{#if tab === 'code'}
						<QuickConnectDisplay onConnected={onconnected}>
							{#snippet view({ phase, code })}
								<div class="flex min-h-12 items-center justify-center">
									{#if phase === 'showing'}
										<p class="text-center font-mono text-2xl tracking-widest break-all">{code}</p>
									{:else if phase === 'error'}
										<p class="text-destructive text-sm">{$_('quickConnect.generateFailed')}</p>
									{:else}
										<Spinner />
									{/if}
								</div>
							{/snippet}
						</QuickConnectDisplay>
					{/if}
				</Tabs.Content>

				<Tabs.Content value="password" class="pt-4">
					<form {onsubmit}>
						<Field.Group>
							<Field.Field>
								<Field.Label for="username">{$_('username')}</Field.Label>
								<Input
									id="username"
									name="username"
									bind:value={username}
									disabled={twoFactorRequired}
									required
								/>
							</Field.Field>
							<Field.Field>
								<Field.Label for="password">{$_('password')}</Field.Label>
								<Input
									id="password"
									name="password"
									type="password"
									bind:value={password}
									disabled={twoFactorRequired}
									required
								/>
							</Field.Field>
							{#if twoFactorRequired}
								<Field.Field>
									<Field.Label for="two-factor">{$_('twoFactor.code')}</Field.Label>
									<InputOTP.Root
										id="two-factor"
										maxlength={6}
										bind:value={twoFactorToken}
										inputmode="numeric"
										autocomplete="one-time-code"
									>
										{#snippet children({ cells })}
											<InputOTP.Group>
												{#each cells as cell, index (index)}
													<InputOTP.Slot {cell} />
												{/each}
											</InputOTP.Group>
										{/snippet}
									</InputOTP.Root>
								</Field.Field>
							{/if}
							{#if error}<Field.Error>{error}</Field.Error>{/if}
							{#if solving}
								<p class="text-muted-foreground flex items-center gap-2 text-sm">
									<Spinner />{$_('verifyingCaptcha')}
								</p>
							{/if}
							<Field.Field orientation="horizontal" class="flex-wrap justify-end">
								{#if twoFactorRequired}
									<Button type="button" variant="ghost" onclick={oncancelTwoFactor}>
										{$_('cancel')}
									</Button>
								{:else}
									{#if canCancel}
										<Button type="button" variant="outline" onclick={oncancel}>
											{$_('cancel')}
										</Button>
									{/if}
									<Button
										type="button"
										variant="ghost"
										disabled={!registrationAllowed}
										onclick={ontoggleRegister}
									>
										{$_(needToRegister ? 'needLogin' : 'needRegister')}
									</Button>
								{/if}
								<Button type="submit" disabled={blocked}>
									{$_(needToRegister ? 'createAccount' : 'login')}
								</Button>
							</Field.Field>
						</Field.Group>
					</form>
				</Tabs.Content>
			</Tabs.Root>
		</Card.Content>
		{#if tab === 'code' && canCancel}
			<Card.Footer class="justify-end">
				<Button type="button" variant="outline" onclick={oncancel}>{$_('cancel')}</Button>
			</Card.Footer>
		{/if}
	</Card.Root>
</div>
