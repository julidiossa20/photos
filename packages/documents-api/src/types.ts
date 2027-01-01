import type { Readable } from 'node:stream';
import type { FormIssue } from '@photos/shared';
import type { DataSource } from 'typeorm';

type Scope = {
  owner: string;
  actor: string;
  authenticated: string;
  role: string;
};
type Staged = { sha256: string; size: number; mime: string };
export type DocumentsDependencies = {
  db: DataSource;
  scope(): Scope;
  error(
    status: number,
    code: string,
    message: string,
    issues?: FormIssue[],
  ): Error;
  maxBytes: number;
  quotaBytes?: number;
  stage<T>(
    scope: Scope,
    name: string,
    input: Readable,
    length: number,
    signal: AbortSignal,
    use: (file: Staged, publish: () => Promise<unknown>) => Promise<T>,
  ): Promise<T>;
  original(
    owner: string,
    sha256: string,
  ): Promise<{ stream: Readable; size: number }>;
  page(owner: string, document: string, page: number): Promise<Readable>;
  /** Read-only server folder shared with the Photos local import, when enabled. */
  localImport?: LocalImportSource;
};

/** One readable file inside a server import source, relative to that source. */
export type LocalImportEntry = {
  path: string;
  size: number;
  /** Stable identity of the original (device, inode and times, or archive checksum). */
  identity: string;
  /** Opens a stream that fails if the file changes while it is read. */
  open(): Promise<Readable>;
};
export type LocalImportSource = {
  /** Only the account configured for server imports, acting as administrator. */
  allowed(): boolean;
  list(): Promise<
    { id: string; name: string; kind: 'folder' | 'zip'; disk?: boolean }[]
  >;
  resolve(
    ids: string[],
  ): Promise<{ name: string; entries(): AsyncIterable<LocalImportEntry> }[]>;
};
