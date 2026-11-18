/**
 * Fail on a value which the types say can't exist, e.g. in the `default` of a `switch` which covers every case. The
 * type checker rejects the call if some case isn't covered.
 *
 * @param value The impossible value.
 * @throws {Error} Always.
 */
export function unreachable(value: never): never {
    throw new Error(`unreachable value: ${JSON.stringify(value)}`);
}
