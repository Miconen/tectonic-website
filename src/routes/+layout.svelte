<script lang="ts">
	import '@fontsource-variable/archivo/wdth.css';
	import '../app.css';
	import { onNavigate } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { SITE_COLOR, SITE_DESCRIPTION, SITE_NAME, type PageMeta } from '#lib/meta.ts';
	import { onMount } from 'svelte';
	import Header from '#lib/components/Header.svelte';
	import Footer from '#lib/components/Footer.svelte';
	import TopProgress from '#lib/components/TopProgress.svelte';

	interface Props { children?: import('svelte').Snippet }

	let { children }: Props = $props();
	let showWipBanner = $state(false);

	// Link previews: the page's own `meta`, or the site's defaults.
	let meta = $derived((page.data as { meta?: PageMeta }).meta ?? {});
	let metaImage = $derived(
		meta.image ? new URL(meta.image, page.url.origin).href : `${page.url.origin}/favicon.svg`
	);

	onMount(() => {
		if (!sessionStorage.getItem('hideWipBanner')) {
			showWipBanner = true;
		}
	});

	function closeBanner() {
		showWipBanner = false;
		sessionStorage.setItem('hideWipBanner', 'true');
	}

	// Progressive enhancement: view transitions API
	onNavigate((navigation) => {
		if (navigation.shallow && navigation.type === 'goto') return;
		if (!document.startViewTransition) return;

		return new Promise((resolve) => {
			try {
				const transition = document.startViewTransition(async () => {
					resolve();
					await navigation.complete;
				});
				transition.finished.catch(() => {});
				transition.ready.catch(() => {});
			} catch (e) {
				resolve();
			}
		});
	});
</script>

<svelte:head>
	<meta name="description" content={meta.description ?? SITE_DESCRIPTION} />
	<meta property="og:site_name" content={SITE_NAME} />
	<meta property="og:type" content="website" />
	<meta property="og:url" content={page.url.href} />
	<meta property="og:title" content={meta.title ?? SITE_NAME} />
	<meta property="og:description" content={meta.description ?? SITE_DESCRIPTION} />
	{#if meta.image}<meta property="og:image" content={metaImage} />{/if}
	<meta name="theme-color" content={meta.color ?? SITE_COLOR} />
</svelte:head>

<TopProgress />

{#if showWipBanner}
	<div class="wip-banner">
		<div class="wip-banner-inner">
			<span>
				<strong>Work in progress</strong>
				&nbsp;—&nbsp; Features may break and the domain will change in the future.
			</span>

			<button
				class="wip-close"
				aria-label="Close"
				onclick={closeBanner}
			>
				<svg
					width="14"
					height="14"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
				>
					<path d="M18 6 6 18"></path><path d="m6 6 12 12"></path>
				</svg>
			</button>
		</div>
	</div>
{/if}

<Header />
<!-- Dim content while navigating -->

<main
	class="container"
	class:navigating={!!navigating.to}
>{@render children?.()}</main>

<Footer />

<style>
	main {
		transition: opacity 120ms ease;
	}
	main.navigating {
		opacity: 0.55;
		pointer-events: none;
	}
</style>
