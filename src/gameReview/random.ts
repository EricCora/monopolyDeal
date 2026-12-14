/** Fixed, independent streams for deals and for decisions. No match identifier, clock or recording data. */
export function mix(value: number): number {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}

export function stream(world: number, channel: number): () => number {
  let counter = mix(world + Math.imul(channel, 0x9e3779b9));
  return () => mix(counter = (counter + 0x9e3779b9) >>> 0) / 0x100000000;
}
