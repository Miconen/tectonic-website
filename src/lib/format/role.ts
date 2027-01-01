/** A Discord role colour as CSS; Discord uses 0 for "no colour". */
export function roleColor(color: number | undefined | null): string | undefined {
	return color ? `#${color.toString(16).padStart(6, '0')}` : undefined;
}
