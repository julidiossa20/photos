import {
  type PluginListenerHandle,
  registerPlugin,
  WebPlugin,
} from '@capacitor/core';
import { unavailable } from './core';

/** A file reference owned by Android; content never crosses the bridge. */
export interface NativeFile {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  lastModified?: number;
}
export interface DownloadProgress {
  url: string;
  bytes: number;
  total: number;
}

export interface PhotosFilesPlugin {
  pickMedia(options: {
    multiple: boolean;
    types: 'images' | 'videos' | 'all';
  }): Promise<{ files: NativeFile[] }>;
  pickDocuments(options: {
    multiple: boolean;
    mimeTypes?: string[];
  }): Promise<{ files: NativeFile[] }>;
  capturePhoto(): Promise<{ file: NativeFile }>;
  scanPages(): Promise<{ pages: NativeFile[] }>;
  buildPdf(options: {
    pages: string[];
    fileName: string;
  }): Promise<{ file: NativeFile }>;
  getSharedFiles(): Promise<{ files: NativeFile[] }>;
  download(options: {
    url: string;
    fileName: string;
    mimeType: string;
    authenticated: boolean;
  }): Promise<{ uri: string }>;
  open(options: { uri: string; mimeType: string }): Promise<void>;
  share(options: { uri: string; mimeType: string }): Promise<void>;
  shareRemote(options: {
    url: string;
    fileName: string;
    mimeType: string;
  }): Promise<void>;
  addListener(
    event: 'sharedFiles',
    handler: (data: { files: NativeFile[] }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    event: 'downloadProgress',
    handler: (data: DownloadProgress) => void,
  ): Promise<PluginListenerHandle>;
}

class PhotosFilesWeb extends WebPlugin {
  pickMedia = unavailable;
  pickDocuments = unavailable;
  capturePhoto = unavailable;
  scanPages = unavailable;
  buildPdf = unavailable;
  async getSharedFiles() {
    return { files: [] };
  }
  download = unavailable;
  open = unavailable;
  share = unavailable;
  shareRemote = unavailable;
}

export const PhotosFiles = registerPlugin<PhotosFilesPlugin>('PhotosFiles', {
  web: () => new PhotosFilesWeb() as unknown as PhotosFilesPlugin,
});
