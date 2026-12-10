import crypto from 'node:crypto';

import type { TokenEntry } from './token-file.js';
import type { AuthResult, Authenticate } from './types.js';

const HEADER_PATTERN = /^bearer ([^\s,]+)$/i;
const TOKEN_PATTERN = /^nxr_[A-Za-z0-9_-]{43}$/;
const DENIED: AuthResult = Object.freeze({ ok: false });

/**
 * Static-token implementation of the authentication seam (design §6.1/§6.2). Internally synchronous; the presented
 * token's SHA-256 is compared with every stored hash using timingSafeEqual without early exit.
 */
export function createStaticTokenAuthenticator(entries: readonly TokenEntry[], now: () => Date): Authenticate {
  const evaluate = (authorization: string | undefined): AuthResult => {
    if (authorization === undefined) return DENIED;
    const match = HEADER_PATTERN.exec(authorization);
    const token = match?.[1];
    if (token === undefined || !TOKEN_PATTERN.test(token)) return DENIED;
    const presented = crypto.createHash('sha256').update(token).digest();
    let matched: TokenEntry | undefined;
    for (const entry of entries) {
      if (crypto.timingSafeEqual(presented, entry.sha256) && matched === undefined) matched = entry;
    }
    if (matched === undefined) return DENIED;
    const notAfter = matched.principal.notAfter;
    if (notAfter !== undefined && now().getTime() >= notAfter.getTime()) return DENIED;
    return { ok: true, principal: matched.principal };
  };
  return (authorization) => Promise.resolve(evaluate(authorization));
}

/** Generates a token (`nxr_` + base64url of 32 CSPRNG bytes) and its SHA-256 hex for the token file. */
export function generateRemoteToken(): { readonly token: string; readonly sha256Hex: string } {
  const token = `nxr_${crypto.randomBytes(32).toString('base64url')}`;
  return { token, sha256Hex: crypto.createHash('sha256').update(token).digest('hex') };
}
