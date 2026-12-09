import { describe, expect, it } from 'vitest';
import { decodeVector, encodeVector, SHARED_ENCODING, vectorDigest } from '../../../../src/storage/shared-embedding/codec.js';

describe('shared embedding codec', () => {
  it('uses the f32le encoding tag', () => { expect(SHARED_ENCODING).toBe('f32le'); });

  it('round-trips float32 values exactly', () => {
    const vector = [0.5, -0.25, 1, Math.fround(0.1)];
    const blob = encodeVector(vector);
    expect(blob.length).toBe(16);
    expect(blob.readFloatLE(4)).toBe(-0.25);
    expect(decodeVector(blob, 4)).toEqual(vector);
  });

  it('matches Math.fround of a float64 vector', () => {
    const vector = [0.123456789012345, -3.14159265358979, 1e-9, 42.000000001];
    expect(decodeVector(encodeVector(vector), vector.length)).toEqual(vector.map(Math.fround));
  });

  it('rejects wrong length and non-finite values', () => {
    expect(decodeVector(encodeVector([1, 2]), 3)).toBeUndefined();
    const blob = Buffer.alloc(8); blob.writeFloatLE(Number.NaN, 0);
    expect(decodeVector(blob, 2)).toBeUndefined();
    blob.writeFloatLE(Number.POSITIVE_INFINITY, 0);
    expect(decodeVector(blob, 2)).toBeUndefined();
    expect(() => encodeVector([1, Number.NaN])).toThrow(RangeError);
    expect(() => encodeVector([1, 3.5e38])).toThrow(RangeError);
  });

  it('digest changes with key, dimensions or bytes', () => {
    const blob = encodeVector([1, 2]);
    const digest = vectorDigest('k', 2, blob);
    expect(digest).toHaveLength(32);
    expect(vectorDigest('k2', 2, blob).equals(digest)).toBe(false);
    expect(vectorDigest('k', 3, blob).equals(digest)).toBe(false);
    expect(vectorDigest('k', 2, encodeVector([1, 2.5])).equals(digest)).toBe(false);
    expect(vectorDigest('k', 2, Buffer.from(blob)).equals(digest)).toBe(true);
  });
});
