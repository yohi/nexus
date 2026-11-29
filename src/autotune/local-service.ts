import { readFile, readdir, readlink } from 'node:fs/promises';
import { basename } from 'node:path';

/**
 * Fail closed unless every listener on the requested loopback port can be
 * attributed to a locally visible Ollama executable. This intentionally does
 * not support proxies or services hidden by procfs permissions/namespaces.
 */
export async function isLocalOllamaService(endpoint: string, deadline: number): Promise<boolean> {
  if (process.platform !== 'linux') return false;
  const url = new URL(endpoint);
  const port = Number(url.port || 80);
  const hexPort = port.toString(16).toUpperCase().padStart(4, '0');
  const files = url.hostname === '[::1]' ? ['/proc/net/tcp6'] : ['/proc/net/tcp'];
  const inodes = new Set<string>();
  try {
    for (const file of files) {
      const lines = (await readFile(file, 'utf8')).split('\n').slice(1);
      for (const line of lines) {
        const fields = line.trim().split(/\s+/);
        const local = fields[1]?.split(':');
        if (local?.[1] !== hexPort || fields[3] !== '0A' || fields[9] === undefined) continue;
        const valid = url.hostname === '[::1]'
          ? ['00000000000000000000000000000000', '00000000000000000000000001000000'].includes(local[0] ?? '')
          : ['00000000', '0100007F'].includes(local[0] ?? '');
        if (valid) inodes.add(fields[9]);
      }
    }
    if (inodes.size === 0) return false;
    const processes = (await readdir('/proc')).filter((name) => /^\d+$/.test(name));
    if (processes.length > 32768) return false;
    for (const pid of processes) {
      if (Date.now() >= deadline) return false;
      const executable = await readlink(`/proc/${pid}/exe`).catch(() => '');
      if (basename(executable) !== 'ollama') continue;
      const directory = `/proc/${pid}/fd`;
      const descriptors = await readdir(directory).catch(() => [] as string[]);
      for (const fd of descriptors.slice(0, 16384)) {
        if (Date.now() >= deadline) return false;
        const target = await readlink(`${directory}/${fd}`).catch(() => '');
        const match = /^socket:\[(\d+)]$/.exec(target);
        if (match?.[1] !== undefined) inodes.delete(match[1]);
      }
      if (inodes.size === 0) return true;
    }
  } catch {
    return false;
  }
  return false;
}
