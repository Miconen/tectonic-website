<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();
</script>

<div class="stack">
	<p class="managed small muted">
		Managing
		<strong>{data.managed.name ?? 'an unknown guild'}</strong>
		<span class="mono tiny">{data.managed.id}</span>
	</p>
	{#if data.managed.discordError}
		<p class="notice notice-error" role="alert">
			The site can't reach this guild on Discord with its bot token, so Discord roles, channels
			and names can't load and nothing can be saved. Check that <code>DISCORD_BOT_TOKEN</code> is
			set and its bot is in the guild above.
			<br /><small class="muted mono">{data.managed.discordError}</small>
		</p>
	{/if}
	{@render children()}
</div>

<style>
	.managed {
		margin: 0;
	}
</style>
