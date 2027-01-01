<script lang="ts">
	import { page } from '$app/state';
	import LeaderboardTable from '#lib/components/shared/LeaderboardTable.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let guildId = $derived(page.params.guild_id as string | undefined);

	let filter = $state('');
	let filtered = $derived.by(() => {
		const f = filter.trim().toLowerCase();
		if (!f) return data.leaderboard;
		return data.leaderboard.filter((u) => {
			const primary = u.rsns?.[0]?.rsn ?? '';
			return (
				(u.discordName ?? '').toLowerCase().includes(f) || primary.toLowerCase().includes(f)
			);
		});
	});
</script>

<svelte:head>
	<title>Leaderboard — Tectonic</title>
</svelte:head>

<section class="stack">
	<div class="row-between">
		<h1 class="display">Leaderboard</h1>
		<input type="search" placeholder="Search" aria-label="Search members" bind:value={filter} />
	</div>

	{#if filtered.length === 0}
		<div class="empty-state">No members match your filter.</div>
	{:else}
		<LeaderboardTable users={filtered} guildId={guildId} />
	{/if}
</section>
