// OWNER: aozora agent. Fetch the raw bytes of a work: mirror first, then the optional proxy.
import type { AozoraLink } from '../../types';

export class FetchWorkError extends Error {
  constructor(
    public kind: 'offline' | 'not-found' | 'network' | 'too-large',
    message: string,
  ) {
    super(message);
  }
}

export async function fetchWorkBytes(
  link: AozoraLink,
  opts: { proxyBase?: string; signal?: AbortSignal; onProgress?: (loaded: number, total?: number) => void } = {},
): Promise<ArrayBuffer> {
  throw new Error('not implemented');
}
