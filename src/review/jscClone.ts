// esbuild injects only into the bundled JavaScriptCore evaluator. The rules
// clone plain state, turns and actions. Keep repeated references and undefined
// values intact, including the two debt ledger aliases in No Mercy.
declare function reviewInterrupted(): boolean;
let clones = 0;

export function structuredClone<T>(input: T): T {
  if ((clones++ & 15) === 0 && reviewInterrupted()) throw new Error('Interrupted');
  const seen = new Map<object, unknown>();
  function copy(value: unknown): unknown {
    if (value === null || typeof value !== 'object') return value;
    const previous = seen.get(value);
    if (previous) return previous;
    if (Array.isArray(value)) {
      const result: unknown[] = [];
      seen.set(value, result);
      for (const element of value) result.push(copy(element));
      return result;
    }
    if (Object.getPrototypeOf(value) !== Object.prototype) throw new Error('Unsupported state');
    const result: Record<string, unknown> = {};
    seen.set(value, result);
    for (const key of Object.keys(value)) {
      if (key === '__proto__') throw new Error('Invalid field');
      result[key] = copy((value as Record<string, unknown>)[key]);
    }
    return result;
  }
  return copy(input) as T;
}
