import {
  type PluginListenerHandle,
  registerPlugin,
  WebPlugin,
} from '@capacitor/core';
import type { ReceiptLink } from '@photos/shared';
import { unavailable } from './core';

export type TransferTarget = 'media' | 'document';
export type TransferSource = 'manual' | 'backup' | 'share' | 'capture';
export type TransferStatus =
  | 'queued'
  | 'uploading'
  | 'paused'
  | 'waiting_network'
  | 'waiting_charging'
  | 'failed'
  | 'completed'
  | 'duplicate'
  | 'cancelled';
export interface TransferRequest {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  target: TransferTarget;
  source: TransferSource;
  /** Home bill or movement the receipt is linked to once uploaded. */
  link?: ReceiptLink;
}
export interface TransferItem {
  id: string;
  name: string;
  size: number;
  bytesSent: number;
  target: TransferTarget;
  source: TransferSource;
  status: TransferStatus;
  error?: string;
  link?: ReceiptLink & { status?: 'linked' | 'pending' };
  updatedAt: string | number;
}
export interface TransferTotals {
  count: number;
  pending: number;
  failed: number;
  completed: number;
  bytes: number;
  bytesSent: number;
}
export interface TransferProgress {
  id: string;
  bytesSent: number;
  size: number;
  status: TransferStatus;
  speedBps: number;
}

export interface PhotosTransferPlugin {
  enqueue(options: { items: TransferRequest[] }): Promise<{ ids: string[] }>;
  list(): Promise<{ items: TransferItem[]; totals: TransferTotals }>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  cancel(options: { id: string }): Promise<void>;
  retry(options?: { id?: string }): Promise<void>;
  clearFinished(): Promise<void>;
  setConstraints(options: {
    wifiOnly: boolean;
    chargingOnly: boolean;
  }): Promise<void>;
  addListener(
    event: 'transferProgress',
    handler: (data: TransferProgress) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    event: 'transferChanged',
    handler: (data: unknown) => void,
  ): Promise<PluginListenerHandle>;
}

const emptyTotals: TransferTotals = {
  count: 0,
  pending: 0,
  failed: 0,
  completed: 0,
  bytes: 0,
  bytesSent: 0,
};

class PhotosTransferWeb extends WebPlugin {
  enqueue = unavailable;
  async list() {
    return { items: [] as TransferItem[], totals: { ...emptyTotals } };
  }
  pause = unavailable;
  resume = unavailable;
  cancel = unavailable;
  retry = unavailable;
  clearFinished = unavailable;
  setConstraints = unavailable;
}

export const PhotosTransfer = registerPlugin<PhotosTransferPlugin>(
  'PhotosTransfer',
  { web: () => new PhotosTransferWeb() as unknown as PhotosTransferPlugin },
);
