<script lang="ts">
	let { data } = $props();

	const sections = [
		{ href: '/admin/ranks', title: 'Ranks', sub: 'Rank tiers: points needed, icons, Discord roles.' },
		{
			href: '/admin/settings',
			title: 'Settings',
			sub: 'Point multiplier, tracked PB positions, moderation and log channels.'
		}
	];
</script>

<svelte:head>
	<title>Admin — Tectonic</title>
</svelte:head>

<section class="stack-lg">
	<div>
		<h1 class="display">Admin</h1>
		<p class="muted">Logged in as {data.user.username}.</p>
	</div>

	<div class="grid-auto">
		{#each sections as s (s.href)}
			<a href={s.href} class="card admin-link">
				<div class="card-header">{s.title}</div>
				<div class="card-sub">{s.sub}</div>
			</a>
		{/each}
	</div>
</section>

<style>
	.admin-link {
		display: block;
		color: inherit;
		transition: border-color 120ms ease;
	}
	.admin-link:hover {
		text-decoration: none;
		border-color: var(--color-accent);
	}
</style>
