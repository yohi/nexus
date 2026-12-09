import type { NexusRuntime, NexusRuntimeOptions } from '../index.js';
import type { RuntimeObserver } from '../../observability/runtime-observer.js';
import type { SqliteMetadataStore } from '../../storage/metadata-store.js';
import type { LanceVectorStore } from '../../storage/vector-store.js';
import type { EventQueue } from '../../indexer/event-queue.js';
import type { EmbeddingProviderFactory } from './plugins.js';
import type { PathSanitizer } from '../path-sanitizer.js';
import type { RuntimeDiagnosticContext } from '../../observability/diagnostic-stage-trace.js';
import type { WriterAdmission } from '../storage-ownership/admission.js';

export interface RuntimeAssemblyDependencies {
  readonly createEmbeddingProvider?: EmbeddingProviderFactory;
  readonly observer?: RuntimeObserver;
  readonly diagnosticTraceContext?: RuntimeDiagnosticContext;
  /** Issued writer admission transferred by the CLI/Factory; consumed once. Absent => the Assembly admits itself. */
  readonly writerAdmission?: WriterAdmission;
  /** Internal: fail-fast reaction to a lost writer lease; overrides the process-level handler. */
  readonly onWriterLeaseLost?: (error: Error) => void;
  /** Internal: lost-lease detection interval (tests only). */
  readonly writerLeaseCheckIntervalMs?: number;
  /** Internal: hook after a canonical source read (tests only). */
  readonly afterCanonicalSourceRead?: (filePath: string) => void | Promise<void>;
  /** Nexus #389 remote mode: 'disabled' starts no metrics HTTP server, port file or aggregator registration. */
  readonly metricsHttp?: 'enabled' | 'disabled';
  /** Nexus #389 remote mode: applied to every runtime log message before it is written to indexer.log. */
  readonly logRedactor?: (text: string) => string;
  /** Nexus #389 remote mode: called synchronously for every watcher-originated event, before enqueueing. */
  readonly onSourceEvent?: (event: { readonly type: string; readonly filePath: string }) => void;
  /** Nexus #389 remote mode: 'fatal' makes any watcher start failure (including EMFILE/ENOSPC) reject initialize(). */
  readonly watcherStartFailure?: 'warn' | 'fatal';
}
export interface RuntimeDiagnostics {
  readonly metadataDbPath: string;
  readonly vectorDbPath: string;
  readonly sanitizer: PathSanitizer;
  readonly metadataStore: SqliteMetadataStore;
  readonly vectorStore: LanceVectorStore;
  readonly queueSnapshot: () => Readonly<{
    size: number; postScanSize: number; dropped: number; state: ReturnType<EventQueue['getState']>;
    postScanActive: boolean;
  }>;
  readonly pendingDrainCount: () => number;
  readonly stateRevision: () => number;
}
export interface RuntimeAssembly {
  readonly runtime: NexusRuntime;
  readonly options: NexusRuntimeOptions;
  readonly diagnostics: RuntimeDiagnostics;
}
