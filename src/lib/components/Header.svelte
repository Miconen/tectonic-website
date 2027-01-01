<script lang="ts">
	import { page } from '$app/state';
	import ThemeSwitcher from './ThemeSwitcher.svelte';
	import GlobalSearch from './GlobalSearch.svelte';
	import { guildPath } from '#lib/api/paths.ts';
	import { onMount, onDestroy } from 'svelte';

	let guildId = $derived(page.params.guild_id as string | undefined);
	let user = $derived(page.data.viewer ?? null);
	let loginHref = $derived(`/auth/login?redirectTo=${encodeURIComponent(page.url.pathname + page.url.search)}`);

	const links = [
		{ href: '/leaderboard', label: 'Leaderboard' },
		{ href: '/pbs', label: 'Bosses & PBs' },
		{ href: '/events', label: 'Events' },
		{ href: '/ranks', label: 'Guild Info' }
	];

	function isActive(href: string): boolean {
		const current = page.url.pathname;
		const target = guildPath(guildId, href);
		return current === target || current.startsWith(target + '/');
	}

	let mobileMenuOpen = $state(false);

	function toggleMenu() {
		mobileMenuOpen = !mobileMenuOpen;
	}

	function closeMenu() {
		mobileMenuOpen = false;
	}

	// Close menu on click outside
	function handleOutsideClick(e: MouseEvent) {
		const target = e.target as HTMLElement;
		if (!target.closest('.site-header')) {
			closeMenu();
		}
	}

	onMount(() => {
		document.addEventListener('click', handleOutsideClick);
	});

	onDestroy(() => {
		if (typeof document !== 'undefined') {
			document.removeEventListener('click', handleOutsideClick);
		}
	});

	$effect(() => {
		// Close menu when navigating away
		if (page.url) {
			closeMenu();
		}
	});
</script>

<header class="site-header">
	<div class="site-header-inner">
		<button class="burger-btn" aria-label="Toggle menu" onclick={toggleMenu}>
			<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
				{#if mobileMenuOpen}
					<path d="M18 6 6 18"></path><path d="m6 6 12 12"></path>
				{:else}
					<line x1="4" x2="20" y1="12" y2="12"></line><line x1="4" x2="20" y1="6" y2="6"></line><line x1="4" x2="20" y1="18" y2="18"></line>
				{/if}
			</svg>
		</button>

		<a class="brand" href={guildPath(guildId, '/')}>Tectonic</a>
		
		<nav class="desktop-nav">
			{#each links as link (link.href)}
				<a
					href={guildPath(guildId, link.href)}
					class:active={isActive(link.href)}
				>
					{link.label}
				</a>
			{/each}
		</nav>
		
		<GlobalSearch />
		<ThemeSwitcher />

		<div class="account">
			{#if user}
				{#if user.isMod}
					<a
						href="/admin"
						class="admin-link"
						class:active={page.url.pathname.startsWith('/admin')}
					>Admin</a>
				{/if}
				<span class="account-name muted" title={user.id}>{user.username}</span>
				<form method="POST" action="/auth/logout">
					<button type="submit" class="link-btn">Log out</button>
				</form>
			{:else}
				<a href={loginHref}>Log in</a>
			{/if}
		</div>
	</div>

	{#if mobileMenuOpen}
		<div class="mobile-nav">
			{#each links as link (link.href)}
				<a
					href={guildPath(guildId, link.href)}
					class="mobile-nav-link"
					class:active={isActive(link.href)}
					onclick={closeMenu}
				>
					{link.label}
				</a>
			{/each}
			{#if user?.isMod}
				<a
					href="/admin"
					class="mobile-nav-link"
					class:active={page.url.pathname.startsWith('/admin')}
					onclick={closeMenu}
				>
					Admin
				</a>
			{/if}
		</div>
	{/if}
</header>

<style>
	.account {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		white-space: nowrap;
		font-size: 0.9rem;
	}

	.account form {
		margin: 0;
	}

	.account .link-btn {
		background: transparent;
		border: none;
		padding: 0;
		margin: 0;
		width: auto;
		color: var(--color-text-muted);
		font: inherit;
		cursor: pointer;
	}

	.account .link-btn:hover {
		color: var(--color-text);
	}

	@media (max-width: 1279px) {
		.account-name {
			display: none;
		}
	}
	@media (max-width: 1023px) {
		.admin-link {
			display: none;
		}
	}

	.burger-btn {
		display: none;
		background: transparent;
		border: none;
		color: var(--color-text);
		padding: var(--space-2) 0;
		margin-right: var(--space-2);
		cursor: pointer;
	}

	.mobile-nav {
		display: none;
		position: absolute;
		top: 100%;
		left: 0;
		right: 0;
		background: var(--color-surface);
		border-bottom: 1px solid var(--color-border);
		box-shadow: var(--shadow-2);
		padding: var(--space-2) 0;
		flex-direction: column;
	}

	.mobile-nav-link {
		padding: var(--space-3) var(--space-4);
		font-weight: 500;
		color: var(--color-text-muted);
		border-left: 3px solid transparent;
	}

	.mobile-nav-link:hover {
		background: var(--color-surface-2);
		color: var(--color-text);
		text-decoration: none;
	}

	.mobile-nav-link.active {
		color: var(--color-text);
		border-left-color: var(--color-accent);
		background: var(--color-surface-2);
	}

	@media (max-width: 1023px) {
		.burger-btn {
			display: flex;
			align-items: center;
			justify-content: center;
		}
		.mobile-nav {
			display: flex;
		}
	}
</style>
