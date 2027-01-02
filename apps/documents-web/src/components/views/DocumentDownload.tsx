import { isNative } from '@photos/native';
import { NativeFileStatus, useNativeFile } from '@photos/native/panels';
import { Icon } from '@photos/ui/Icon';
import type { ReactNode } from 'react';
import { api } from '../../api';

/**
 * Download of a protected document. Browsers use a normal link; Android
 * downloads with the Bearer session and only saves after the person presses
 * the button, so documents never reach shared storage on their own.
 */
export function DocumentDownload({
  id,
  asset = 'original',
  fileName,
  mimeType,
  className,
  title,
  label,
  share = false,
  children,
}: {
  id: string;
  asset?: 'original' | 'bundle.zip';
  fileName: string;
  mimeType: string;
  className: string;
  title?: string;
  label?: string;
  share?: boolean;
  children: ReactNode;
}) {
  const file = useNativeFile();
  const url = api.documentUrl(id, asset);
  if (!isNative())
    return (
      <a
        className={className}
        href={url}
        download
        title={title}
        aria-label={label}
      >
        {children}
      </a>
    );
  const request = { url, fileName, mimeType };
  return (
    <>
      <button
        type="button"
        className={className}
        title={title}
        aria-label={label}
        disabled={file.busy}
        onClick={() => void file.download(request)}
      >
        {children}
      </button>
      {share && (
        <button
          type="button"
          className={className}
          title="Compartir"
          aria-label={`Compartir ${fileName}`}
          disabled={file.busy}
          onClick={() => void file.share(request)}
        >
          <Icon name="upload" /> Compartir
        </button>
      )}
      <NativeFileStatus file={file} />
    </>
  );
}
