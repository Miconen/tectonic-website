export function formatBossName(displayName: string, category: string): string {
	if (!category) return displayName;
	
	const d = displayName.toLowerCase();
	const c = category.toLowerCase();
	
	// If the display name already contains the category (e.g. "Zulrah" in "Zulrah")
	// or the category contains the display name, don't combine them.
	if (d.includes(c) || c.includes(d)) {
		return displayName;
	}
	
	// For bosses that are missing context in their display name (like "Solo", "Challenge Mode")
	return `${category} ${displayName}`;
}

export function formatBossNameParts(displayName: string, category: string): { categoryText: string | null, bossText: string } {
	if (!category) return { categoryText: null, bossText: displayName };
	
	const d = displayName.toLowerCase();
	const c = category.toLowerCase();
	
	if (d.includes(c) || c.includes(d)) {
		return { categoryText: null, bossText: displayName };
	}
	
	return { categoryText: category, bossText: displayName };
}

/** The exact team size a boss takes (solo is one), or null when any number goes (ToA, Sepulchre). */
export function teamSize(boss: { solo: boolean; team_size?: number | null }): number | null {
	if (boss.solo) return 1;
	return boss.team_size ?? null;
}
