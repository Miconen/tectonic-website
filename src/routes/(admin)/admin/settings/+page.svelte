<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let saved = $derived(page.url.searchParams.get('saved') === '1');
	let pending = $state(false);

	type Channel = NonNullable<PageData['channels']>[number];

	/** Channels grouped under their category, in Discord's order. */
	let groups = $derived.by(() => {
		const out: { category: string | null; channels: Channel[] }[] = [];
		for (const c of data.channels ?? []) {
			const last = out.at(-1);
			if (last && last.category === c.category) last.channels.push(c);
			else out.push({ category: c.category, channels: [c] });
		}
		return out;
	});
	let channelIds = $derived(new Set((data.channels ?? []).map((c) => c.id)));
</script>

<svelte:head>
	<title>Settings — Admin — Tectonic</title>
</svelte:head>

{#snippet channelSelect(name: string, label: string, current: string | null, hint: string)}
	<label>
		{label}
		<select name={name} disabled={data.channels === null}>
			{#if !current}
				<option value="" selected>Not set</option>
			{:else if !channelIds.has(current)}
				<option value={current} selected>Unknown channel ({current})</option>
			{/if}
			{#each groups as group (group.category)}
				{#if group.category}
					<optgroup label={group.category}>
						{#each group.channels as c (c.id)}
							<option value={c.id} selected={c.id === current}>#{c.name}</option>
						{/each}
					</optgroup>
				{:else}
					{#each group.channels as c (c.id)}
						<option value={c.id} selected={c.id === current}>#{c.name}</option>
					{/each}
				{/if}
			{/each}
		</select>
		<small class="muted">{hint}</small>
	</label>
{/snippet}

<section class="stack-lg">
	<div>
		<a href="/admin" class="small muted">← Admin</a>
		<h1 class="display">Settings</h1>
	</div>

	{#if form?.message}
		<p class="notice notice-error" role="alert">{form.message}</p>
	{:else if saved}
		<p class="notice notice-ok" role="status">Settings saved.</p>
	{/if}

	{#if data.channels === null}
		<p class="notice notice-warn">
			Couldn't load the Discord channels, so the channels can't be changed right now.
		</p>
	{/if}

	<form
		method="POST"
		action="?/save"
		class="card settings-form"
		use:enhance={() => {
			pending = true;
			return async ({ update }) => {
				await update({ reset: false });
				pending = false;
			};
		}}
	>
		<div class="grid-form">
			<label>
				Tracked positions per boss
				<input
					type="number"
					name="position_count"
					min="1"
					max="10"
					required
					value={data.settings.position_count}
				/>
				<small class="muted">1–10</small>
			</label>
			<label>
				WOM group ID
				<input
					type="number"
					name="wom_group_id"
					min="0"
					value={data.settings.wom_group_id ?? ''}
					placeholder="Not set"
				/>
				<small class="muted">The number in the group's wiseoldman.net URL. Empty clears it.</small>
			</label>
			{@render channelSelect(
				'mod_channel_id',
				'Moderation channel',
				data.settings.mod_channel_id,
				'Where approval requests are sent.'
			)}
			{@render channelSelect(
				'log_channel_id',
				'Log channel',
				data.settings.log_channel_id,
				'Where the bot logs moderator actions.'
			)}
			{@render channelSelect(
				'points_channel_id',
				'Points channel',
				data.settings.points_channel_id,
				'Where points given from this site are announced, when you tick “Post in Discord”.'
			)}
		</div>
		<div>
			<button type="submit" disabled={pending}>Save settings</button>
		</div>
	</form>
</section>

<style>
	.grid-form {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
		gap: var(--space-4);
		margin-bottom: var(--space-4);
	}
	.grid-form label {
		margin: 0;
	}
	.grid-form input,
	.grid-form select {
		margin-bottom: var(--space-1);
	}
</style>
