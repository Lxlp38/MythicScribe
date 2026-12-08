/** The message of what a script caught: that of an Error, or the thing itself as text. */
export function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
