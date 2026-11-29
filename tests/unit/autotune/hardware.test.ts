import { describe, expect, it } from 'vitest';
import { discoverHardware, parseCpuList } from '../../../src/autotune/hardware.js';

describe('hardware discovery', () => {
  it('counts sparse and ranged cpus without double-counting', () => {
    expect(parseCpuList('0-3,2,6,8-9')).toBe(7);
    expect(parseCpuList('invalid')).toBeUndefined();
  });

  it('separates client cgroup and affinity limits from unknown Ollama limits', async () => {
    const files: Record<string, string> = {
      '/proc/self/status': 'Name:\tnode\nCpus_allowed_list:\t0-3\n',
      '/proc/self/cgroup': '0::/test\n',
      '/sys/fs/cgroup/test/cpu.max': '150000 100000',
      '/sys/fs/cgroup/test/cpuset.cpus.effective': '0-2',
      '/sys/fs/cgroup/test/memory.max': '1048576',
      '/proc/pressure/cpu': 'some avg10=25.00 avg60=0.00 avg300=0.00 total=1',
      '/proc/meminfo': 'MemAvailable: 2000 kB\nSwapTotal: 3000 kB\nSwapFree: 1000 kB\n',
    };
    const result = await discoverHardware({
      logicalCpus: 24, totalMemory: 10000000, freeMemory: 4000000,
      read: async (path) => {
        if (!(path in files)) throw new Error('unavailable');
        return files[path] as string;
      },
    });
    expect(result.client).toMatchObject({ affinityCpus: 4, quotaCpus: 1.5, cpusetCpus: 3, memoryLimitBytes: 1048576 });
    expect(result.ollama).toEqual('UNKNOWN');
    expect(result.pressure.cpuSomeAvg10).toBe(25);
    expect(result.swapUsedBytes).toBe(2048000);
  });

  it('preserves unknown values rather than substituting host capacity', async () => {
    const result = await discoverHardware({
      logicalCpus: 2, totalMemory: 100, freeMemory: 10,
      read: async () => { throw new Error('unavailable'); },
    });
    expect(result.client.affinityCpus).toBeUndefined();
    expect(result.client.quotaCpus).toBeUndefined();
    expect(result.ollama).toBe('UNKNOWN');
  });
});
