/** Room state is JSON data. Hermes can use the same rules without a structuredClone global. */
export function cloneGameData<T>(value: T): T {
  return typeof globalThis.structuredClone === 'function' ? globalThis.structuredClone(value) : JSON.parse(JSON.stringify(value));
}
