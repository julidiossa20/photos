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
};
