<script lang="ts">
	import { guildPath } from '#lib/api/paths.ts';
	import { formatPoints, formatRankText, getRankIconUrl } from '#lib/format/points.ts';
	import type { GuildRankResponse } from '#lib/api/types.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const PAGE = 50;
	let filter = $state('');
	let pageNo = $state(1);

	let ranks = $derived([...((data.ranks ?? []) as GuildRankResponse[])].sort((a, b) => a.min_points - b.min_points));
	const colorOf = (r: GuildRankResponse | undefined) => (r && data.rankColors[r.name]) || undefined;

	/** Everyone in points order, with their place, rank and the way to the next rank. */
	let rows = $derived(
		data.leaderboard.map((u, i) => {
			let t = -1;
			for (let k = 0; k < ranks.length; k++) if (u.points >= ranks[k].min_points) t = k;
			const cur = ranks[t];
			const next = ranks[t + 1];
			const from = cur?.min_points ?? 0;
			const pct = next ? Math.max(0, Math.min(100, Math.round(((u.points - from) / (next.min_points - from)) * 100))) : 100;
			const rsn = u.rsns?.[0]?.rsn ?? u.user_id;
			return {
				id: u.user_id,
				place: i + 1,
				name: u.discordName ?? rsn,
				rsn,
				points: u.points,
				rank: cur,
				icon: getRankIconUrl(cur?.icon),
				next,
				toNext: next ? next.min_points - u.points : 0,
				pct
			};
		})
	);

	let filtered = $derived.by(() => {
		const f = filter.trim().toLowerCase();
		return f ? rows.filter((r) => r.name.toLowerCase().includes(f) || r.rsn.toLowerCase().includes(f)) : rows;
	});
	let pages = $derived(Math.max(1, Math.ceil(filtered.length / PAGE)));
	let visible = $derived(filtered.slice((pageNo - 1) * PAGE, pageNo * PAGE));

	$effect(() => {
		filter;
		pageNo = 1;
	});
</script>

<svelte:head>
	<title>Leaderboard — Tectonic</title>
</svelte:head>

<section class="stack-lg">
	<div class="lb-head">
		<h1 class="display">Leaderboard</h1>
		<input type="search" placeholder="Search" aria-label="Search members" bind:value={filter} />
	</div>

	<div class="card flush lb-card">
		{#if filtered.length === 0}
			<p class="lb-empty">No member matches "{filter.trim()}".</p>
		{:else}
			<table class="lb">
				<thead>
					<tr>
						<th scope="col" class="c-place">Place</th>
						<th scope="col">Member</th>
						<th scope="col" class="c-next wide-only">Next rank</th>
						<th scope="col" class="c-points">Points</th>
					</tr>
				</thead>
				<tbody>
					{#each visible as r (r.id)}
						<tr class={{ podium: r.place <= 3 }}>
							<td class={['place c-place', r.place <= 3 && `medal-${r.place}`]}>{r.place}</td>
							<th scope="row">
								<span class="member">
									{#if r.icon}
										<img src={r.icon} alt="" class="rank-icon" />
									{:else}
										<span class="gem" style:background={colorOf(r.rank)} aria-hidden="true"></span>
									{/if}
									<span class="who">
										<a href={guildPath(data.guildId, `/users/${encodeURIComponent(r.rsn)}`)} class="name">{r.name}</a>
										{#if r.rank}<span class="rank-name">{formatRankText(r.rank.name)}</span>{/if}
									</span>
								</span>
							</th>
							<td class="c-next wide-only">
								<span class="progress">
									<span class="track" role="presentation">
										<span class="fill" style:width="{r.pct}%" style:background={colorOf(r.next ?? r.rank)}></span>
									</span>
									<span class="progress-text">
										<span>{r.next ? `${formatPoints(r.toNext)} to ${formatRankText(r.next.name)}` : 'Top rank'}</span>
										<span>{r.pct}%</span>
									</span>
								</span>
							</td>
							<td class="c-points points">{formatPoints(r.points)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if pages > 1}
				<div class="pager">
					<button class="chip" onclick={() => pageNo--} disabled={pageNo === 1}>Previous</button>
					<span class="muted small">Page {pageNo} of {pages}</span>
					<button class="chip" onclick={() => pageNo++} disabled={pageNo === pages}>Next</button>
				</div>
			{/if}
		{/if}
	</div>
</section>

<style>
	.lb-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: var(--space-4);
	}
	.lb-head h1 {
		margin: 0;
	}
	.lb-head input {
		flex: 0 1 17.5rem;
		max-width: none;
		margin: 0;
	}
	.lb-card {
		overflow: hidden;
		padding: 0;
	}
	.lb {
		width: 100%;
		margin: 0;
		border-collapse: separate;
		border-spacing: 0;
		font-variant-numeric: tabular-nums;
	}
	.lb th,
	.lb td {
		padding: var(--space-3) var(--space-4);
		text-align: left;
		vertical-align: middle;
		background: transparent;
		border-bottom: 1px solid var(--color-border);
	}
	.lb tbody tr:last-child > * {
		border-bottom: 0;
	}
	.lb thead th {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--color-text-muted);
	}
	.lb .c-place {
		width: 10%;
		padding-left: var(--space-5);
	}
	.lb .c-points {
		padding-right: var(--space-5);
	}
	.lb .c-next {
		width: 34%;
		text-align: center;
	}
	.lb .c-points {
		width: 22%;
		text-align: right;
	}
	.place {
		font-weight: 900;
		font-stretch: 125%;
		font-size: 1.125rem;
		line-height: 1;
		color: var(--color-text-muted);
	}
	.podium .place {
		font-size: 2.125rem;
	}
	.medal-1 {
		color: var(--color-gold);
	}
	.medal-2 {
		color: var(--color-silver);
	}
	.medal-3 {
		color: var(--color-bronze);
	}
	.lb th[scope='row'] {
		font-weight: 400;
		color: var(--color-text);
	}
	.member {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}
	.gem {
		width: 12px;
		height: 12px;
		border-radius: 2px;
		transform: rotate(45deg);
		flex: none;
		background: var(--color-text-muted);
	}
	.rank-icon {
		width: 18px;
		height: 18px;
		flex: none;
		image-rendering: pixelated;
	}
	.who {
		display: flex;
		flex-direction: column;
		line-height: 1.3;
		min-width: 0;
	}
	.name {
		font-weight: 700;
		color: var(--color-text);
		text-decoration: none;
	}
	.name:hover {
		text-decoration: underline;
	}
	.podium .name,
	.podium .points {
		font-size: 1.125rem;
	}
	.rank-name {
		font-size: 0.8125rem;
		color: var(--color-text-muted);
	}
	.progress {
		display: flex;
		flex-direction: column;
		gap: 6px;
		width: 13.75rem;
		max-width: 100%;
		margin: 0 auto;
	}
	.track {
		display: block;
		height: 6px;
		border-radius: 3px;
		background: var(--color-surface-2);
		overflow: hidden;
	}
	.fill {
		display: block;
		height: 100%;
		background: var(--color-accent);
	}
	.progress-text {
		display: flex;
		justify-content: space-between;
		gap: var(--space-2);
		font-size: 0.8125rem;
		line-height: 1.2;
		color: var(--color-text-muted);
		white-space: nowrap;
	}
	.points {
		font-weight: 800;
		font-stretch: 112%;
	}
	.lb-empty {
		margin: 0;
		padding: var(--space-6) var(--space-4);
		color: var(--color-text-muted);
	}
	.pager {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: var(--space-3) var(--space-4);
		border-top: 1px solid var(--color-border);
	}
	.pager button:disabled {
		opacity: 0.5;
	}
	@media (max-width: 760px) {
		.wide-only {
			display: none;
		}
		.lb th,
		.lb td {
			padding: var(--space-3);
		}
	}
</style>
