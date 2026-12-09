// Nexus #300: float32 little-endian vector codec for the shared embedding cache (design §6).
// LanceDB stores float32 and integrity preflight compares Math.fround values, so float32 is exact at the point of use.
import { createHash } from 'node:crypto';

export const SHARED_ENCODING = 'f32le';

/** Encodes a vector as float32 LE. Throws RangeError when a component is not finite after float32 conversion. */
export function encodeVector(vector: readonly number[]): Buffer {
  const blob = Buffer.alloc(vector.length * 4);
  vector.forEach((component, index) => {
    const narrowed = Math.fround(component);
    if (!Number.isFinite(narrowed)) throw new RangeError('vector component is not finite as float32');
    blob.writeFloatLE(narrowed, index * 4);
  });
  return blob;
}

/** Decodes a float32 LE blob; undefined when the length does not match or a component is not finite. */
export function decodeVector(blob: Buffer, dimensions: number): number[] | undefined {
  if (!Number.isInteger(dimensions) || dimensions <= 0 || blob.length !== dimensions * 4) return undefined;
  const vector = new Array<number>(dimensions);
  for (let index = 0; index < dimensions; index += 1) {
    const value = blob.readFloatLE(index * 4);
    if (!Number.isFinite(value)) return undefined;
    vector[index] = value;
  }
  return vector;
}

/** sha256(cache_key ‖ 0x00 ‖ 'f32le' ‖ dims(u32le) ‖ vector) */
export function vectorDigest(cacheKey: string, dimensions: number, blob: Buffer): Buffer {
  const dims = Buffer.alloc(4);
  dims.writeUInt32LE(dimensions);
  return createHash('sha256').update(cacheKey, 'utf8').update(Buffer.from([0])).update(SHARED_ENCODING, 'utf8')
    .update(dims).update(blob).digest();
}
