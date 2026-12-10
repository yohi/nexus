/** Redaction for every log sink Nexus manages in remote mode (design §6.6, F-003). */
export function createRedactor(literals: ReadonlyArray<readonly [string, string]>): (text: string) => string {
  const ordered = literals.filter(([literal]) => literal.length > 0).toSorted((left, right) => right[0].length - left[0].length);
  return (text) => {
    let out = text;
    for (const [literal, replacement] of ordered) out = out.replaceAll(literal, replacement);
    return out.replace(/nxr_[A-Za-z0-9_-]{43}/g, 'nxr_[REDACTED]').replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
  };
}

type WriteCallback = (error: Error | null | undefined) => void;

function patchStream(stream: NodeJS.WriteStream, redact: (text: string) => string): () => void {
  const ownWrite = Object.getOwnPropertyDescriptor(stream, 'write');
  const original = stream.write.bind(stream);
  const patched = (chunk: unknown, encodingOrCallback?: BufferEncoding | WriteCallback, callback?: WriteCallback): boolean => {
    const encoding = typeof encodingOrCallback === 'string' ? encodingOrCallback : 'utf8';
    const done = typeof encodingOrCallback === 'function' ? encodingOrCallback : callback;
    const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString(encoding);
    return original(redact(text), 'utf8', done);
  };
  stream.write = patched as typeof stream.write;
  return () => {
    if (stream.write !== (patched as typeof stream.write)) return;
    if (ownWrite === undefined) Reflect.deleteProperty(stream, 'write');
    else Object.defineProperty(stream, 'write', ownWrite);
  };
}

/** Routes process stdout/stderr through the redactor (same patching approach as src/bin/stream-redirect.ts). */
export function installRedactingStreams(redact: (text: string) => string): { detach(): void } {
  const restore = [patchStream(process.stdout, redact), patchStream(process.stderr, redact)];
  let detached = false;
  return {
    detach() {
      if (detached) return;
      detached = true;
      for (const undo of restore) undo();
    },
  };
}
