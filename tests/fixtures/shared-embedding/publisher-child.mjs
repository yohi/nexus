// Test-only child process for multi-process shared embedding store tests (Nexus #300).
// Usage: node --import ../storage-ownership/ts-resolve-hooks.mjs publisher-child.mjs '<json spec>'
// spec: { databasePath, publisher, start, count, dims, batch, loop? }. Prints one JSON line per event on stdout.
const spec = JSON.parse(process.argv[2]);
const { SharedEmbeddingStore } = await import('../../../src/storage/shared-embedding/store.js');
const emit = (event) => process.stdout.write(`${JSON.stringify({ pid: process.pid, ...event })}\n`);
const key = (index) => `embedding:v1:fp:${String(index).padStart(7, '0')}`;
const vector = (publisher, index) =>
  Array.from({ length: spec.dims }, (_, d) => Math.fround(((index + 1) * (d + 1)) / (publisher === 'A' ? 7 : 11)));
const store = SharedEmbeddingStore.open(spec.databasePath, { busyTimeoutMs: 250 });
emit({ event: 'opened' });
const totals = { inserted: 0, conflicts: 0, skippedBusy: 0, invalid: 0, attempted: 0 };
let next = spec.start;
const end = spec.start + spec.count;
while (spec.loop === true || next < end) {
  const size = spec.loop === true ? spec.batch : Math.min(spec.batch, end - next);
  const entries = Array.from({ length: size }, (_, i) => ({ hash: key(next + i), vector: vector(spec.publisher, next + i) }));
  const result = store.publish(entries);
  for (const field of ['inserted', 'conflicts', 'skippedBusy', 'invalid']) totals[field] += result[field];
  totals.attempted += size;
  next += size;
  if (spec.loop === true) emit({ event: 'progress', next });
}
store.close();
emit({ event: 'done', ...totals });
