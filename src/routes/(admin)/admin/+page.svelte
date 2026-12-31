<script lang="ts">
	let { data } = $props();
</script>

<h1 class="display">Admin</h1>
<p class="muted">Logged in as {data.user.username}. Admin tooling will live here.</p>
