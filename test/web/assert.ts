// The assertions that the web tests use: Node's `assert` is not in the browser.

export function ok(value: unknown, message?: string): asserts value {
    if (!value) {
        throw new Error(message ?? `${String(value)} is not truthy`);
    }
}

export function strictEqual<T>(
    actual: unknown,
    expected: T,
    message?: string
): asserts actual is T {
    if (actual !== expected) {
        throw new Error(message ?? `${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
    }
}

/** For values that JSON writes in full, such as arrays of strings. */
export function deepStrictEqual(actual: unknown, expected: unknown, message?: string): void {
    const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
    if (a !== e) {
        throw new Error(message ? `${message}: ${a} is not ${e}` : `${a} is not ${e}`);
    }
}
