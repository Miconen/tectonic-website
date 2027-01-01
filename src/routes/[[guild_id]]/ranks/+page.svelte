<script lang="ts">
	import { page } from '$app/state';
	import { guildPath } from '#lib/api/paths.ts';
	import { formatPoints, getRankIconUrl, formatRankText } from '#lib/format/points.ts';
	import StatStrip from '#lib/components/shared/StatStrip.svelte';
	import StatItem from '#lib/components/shared/StatItem.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let guildId = $derived(page.params.guild_id as string | undefined);
</script>

<svelte:head>
	<title>Guild Information — Tectonic</title>
</svelte:head>

<section class="stack-lg">
	<h1 class="display">Guild Information</h1>

	<StatStrip>
		<StatItem label="Members" value={data.guild.user_count} />
		<StatItem label="Recorded Times" value={data.guild.record_count} />
		<StatItem label="Rank Tiers" value={data.ranks.length} />
	</StatStrip>

	<div class="stack-sm">
		<h2 class="section-heading">Clan Ranks</h2>
		
		{#if data.ranks.length === 0}
			<div class="empty-state">No rank tiers configured.</div>
		{:else}
			<div class="table-wrapper">
				<table class="table table-collapse-mobile">
					<thead>
						<tr>
							<th style="width: 60px; padding-left: var(--space-4);">Icon</th>
							<th>Rank Name</th>
							<th class="num" style="padding-right: var(--space-4);">Points Required</th>
						</tr>
					</thead>
					<tbody>
						{#each data.ranks as rank (rank.name)}
							{@const iconUrl = getRankIconUrl(rank.icon)}
							<tr>
								<td data-label="Icon" style="padding-left: var(--space-4); text-align: center;">
									{#if iconUrl}
										<img src={iconUrl} alt="" style="width: 24px; height: 24px; image-rendering: pixelated; display: block; margin: 0 auto;" />
									{:else}
										<span class="muted">—</span>
									{/if}
								</td>
								<td data-label="Rank Name" style="font-weight: 600;">
									{formatRankText(rank.name)}
								</td>
								<td data-label="Points Required" class="num mono" style="padding-right: var(--space-4); color: var(--color-accent-text);">
									{formatPoints(rank.min_points)}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</section>
