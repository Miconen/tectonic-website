import type { RequestHandler } from './$types';
import { LOGIN_COOKIE, authorizeUrl, newLoginAttempt, safeRedirect } from '#lib/server/oauth.ts';

/**
 * Starts Discord login. `?redirectTo=/path` says where to land afterwards.
 *
 * Answers with a tiny page that sends the browser on to Discord, not with a
 * redirect: link previewers (Discord's own included) follow redirects, so a
 * shared /admin link would otherwise show Discord's embed instead of ours.
 * Previewers don't run the page's refresh, so they stop here and read its
 * title.
 */
export const GET: RequestHandler = ({ url, cookies }) => {
	const { state, verifier, challenge } = newLoginAttempt();
	const redirectTo = safeRedirect(url.searchParams.get('redirectTo'));

	cookies.set(LOGIN_COOKIE, JSON.stringify({ state, verifier, redirectTo }), {
		path: '/auth',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 10 * 60
	});

	const target = escapeHtml(authorizeUrl(url.origin, state, challenge));
	const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Log in — Tectonic</title>
<meta property="og:site_name" content="Tectonic">
<meta property="og:title" content="Tectonic">
<meta property="og:description" content="Log in with Discord to continue.">
<meta name="theme-color" content="#dc2626">
<meta http-equiv="refresh" content="0; url=${target}">
</head>
<body>
<p><a href="${target}">Continue to Discord</a></p>
</body>
</html>`;
	return new Response(html, {
		headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
	});
};

function escapeHtml(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
