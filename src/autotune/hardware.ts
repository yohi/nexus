import { readFile } from 'node:fs/promises';
import { arch, cpus, freemem, platform, totalmem } from 'node:os';
import { posix } from 'node:path';
import type { HardwareConstraints } from './recommendation.js';

export interface HardwareInfo {
  os: string;
  architecture: string;
  cpuModel: string | undefined;
  physicalCpus: 'UNKNOWN';
  totalMemoryBytes: number;
  availableMemoryBytes: number;
  swapUsedBytes?: number;
  pressure: { cpuSomeAvg10: number | null; memorySomeAvg10: number | null; ioSomeAvg10: number | null };
  client: HardwareConstraints & { memoryLimitBytes?: number };
  ollama: 'UNKNOWN';
}

interface HardwareDependencies {
  logicalCpus: number;
  totalMemory: number;
  freeMemory: number;
  read: (path: string) => Promise<string>;
}

export function parseCpuList(input: string): number | undefined {
  const parts = input.trim().split(',');
  const cpus = new Set<number>();
  for (const part of parts) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (match === null) return undefined;
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start || end > 65535) return undefined;
    for (let index = start; index <= end; index++) cpus.add(index);
  }
  return cpus.size || undefined;
}

export async function discoverHardware(deps: HardwareDependencies = {
  logicalCpus: cpus().length,
  totalMemory: totalmem(),
  freeMemory: freemem(),
  read: (path) => readFile(path, 'utf8'),
}): Promise<HardwareInfo> {
  const read = async (path: string): Promise<string | undefined> => deps.read(path).catch(() => undefined);
  const [cpuPressure, memoryPressure, ioPressure, meminfo] = await Promise.all([
    read('/proc/pressure/cpu'), read('/proc/pressure/memory'), read('/proc/pressure/io'), read('/proc/meminfo'),
  ]);
  const pressureValue = (value: string | undefined): number | null => {
    const match = value?.match(/^some\s+avg10=(\d+(?:\.\d+)?)/m);
    return match?.[1] === undefined ? null : Number(match[1]);
  };
  const swapTotal = meminfo?.match(/^SwapTotal:\s+(\d+)\s+kB$/m)?.[1];
  const swapFree = meminfo?.match(/^SwapFree:\s+(\d+)\s+kB$/m)?.[1];
  const available = meminfo?.match(/^MemAvailable:\s+(\d+)\s+kB$/m)?.[1];
  const swapUsed = swapTotal !== undefined && swapFree !== undefined ? (Number(swapTotal) - Number(swapFree)) * 1024 : undefined;
  const status = await read('/proc/self/status');
  const affinityCpus = parseCpuList(status?.match(/^Cpus_allowed_list:\s*(.+)$/m)?.[1] ?? '');
  const cgroup = await read('/proc/self/cgroup');
  const group = cgroup?.match(/^0::(\/[^\n]*)$/m)?.[1];
  const mountInfo = await read('/proc/self/mountinfo');
  const unescapeMountPath = (value: string): string =>
    value.replace(/\\(040|011|012|134)/g, (_match, code: string) =>
      ({ '040': ' ', '011': '\t', '012': '\n', '134': '\\' })[code] ?? _match);
  const cgroup2Mount = mountInfo?.split('\n').flatMap((line) => {
    const separator = line.indexOf(' - ');
    if (separator < 0 || !line.slice(separator + 3).startsWith('cgroup2 ')) return [];
    const fields = line.slice(0, separator).split(' ');
    const root = fields[3];
    const mountPoint = fields[4];
    return root === undefined || mountPoint === undefined ? [] : [{
      root: unescapeMountPath(root), mountPoint: unescapeMountPath(mountPoint),
    }];
  }).filter(({ root }) => group !== undefined && (group === root || group.startsWith(`${root.replace(/\/$/, '')}/`)))
    .sort((a, b) => b.root.length - a.root.length)[0];
  let quotaCpus: number | undefined;
  let cpusetCpus: number | undefined;
  let memoryLimitBytes: number | undefined;
  if (group !== undefined && !group.split('/').includes('..')) {
    const root = cgroup2Mount?.root ?? '/';
    const mountPoint = cgroup2Mount?.mountPoint ?? '/sys/fs/cgroup';
    const relative = group === root ? '' : group.slice(root === '/' ? 1 : root.length + 1);
    let directory = posix.join(mountPoint, relative);
    while (directory === mountPoint || directory.startsWith(`${mountPoint.replace(/\/$/, '')}/`)) {
      const [quota, cpuset, memory] = await Promise.all([
        read(`${directory}/cpu.max`), read(`${directory}/cpuset.cpus.effective`), read(`${directory}/memory.max`),
      ]);
      const match = quota?.trim().match(/^(\d+)\s+(\d+)$/);
      if (match !== null && match !== undefined) {
        const value = Number(match[1]) / Number(match[2]);
        if (Number.isFinite(value) && value > 0) quotaCpus = Math.min(quotaCpus ?? value, value);
      }
      const count = parseCpuList(cpuset ?? '');
      if (count !== undefined) cpusetCpus = Math.min(cpusetCpus ?? count, count);
      const limit = Number(memory?.trim());
      if (memory !== undefined && Number.isSafeInteger(limit) && limit > 0) {
        memoryLimitBytes = Math.min(memoryLimitBytes ?? limit, limit);
      }
      if (directory === mountPoint) break;
      directory = posix.dirname(directory);
    }
  }
  return {
    os: platform(), architecture: arch(), cpuModel: cpus()[0]?.model, physicalCpus: 'UNKNOWN',
    totalMemoryBytes: deps.totalMemory, availableMemoryBytes: available === undefined ? deps.freeMemory : Number(available) * 1024,
    ...(swapUsed === undefined ? {} : { swapUsedBytes: swapUsed }),
    pressure: { cpuSomeAvg10: pressureValue(cpuPressure), memorySomeAvg10: pressureValue(memoryPressure), ioSomeAvg10: pressureValue(ioPressure) },
    client: {
      logicalCpus: deps.logicalCpus,
      ...(affinityCpus === undefined ? {} : { affinityCpus }),
      ...(quotaCpus === undefined ? {} : { quotaCpus }),
      ...(cpusetCpus === undefined ? {} : { cpusetCpus }),
      ...(memoryLimitBytes === undefined ? {} : { memoryLimitBytes }),
    },
    ollama: 'UNKNOWN',
  };
}
