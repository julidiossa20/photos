// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
  isNative: vi.fn(() => false),
  enqueue: vi.fn(),
  list: vi.fn(),
  capturePhoto: vi.fn(),
  listener: undefined as undefined | (() => void),
}));
const receipts = vi.hoisted(() => ({
  uploadReceipt: vi.fn(),
  retryReceiptLink: vi.fn(),
  pendingReceiptLinks: vi.fn(async () => []),
}));

vi.mock('@photos/native', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@photos/native')>()),
  isNative: native.isNative,
  PhotosFiles: { capturePhoto: native.capturePhoto },
  PhotosTransfer: {
    enqueue: native.enqueue,
    list: native.list,
    addListener: async (_event: string, handler: () => void) => {
      native.listener = handler;
      return { remove: async () => {} };
    },
  },
}));
vi.mock('../../services/receiptUpload', () => receipts);

const { ReceiptCapture } = await import('./ReceiptCapture');
const target = {
  kind: 'bill',
  id: '00000000-0000-4000-8000-0000000000b1',
} as const;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  native.isNative.mockReturnValue(false);
});

function choose() {
  const file = new File(['pdf'], 'luz.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByLabelText('Archivo del recibo'), {
    target: { files: [file] },
  });
  return file;
}

it('uploads the receipt tied to the bill and reports the link', async () => {
  receipts.uploadReceipt.mockResolvedValue({
    target: 'document',
    link: { ...target, status: 'linked' },
  });
  const onLinked = vi.fn();
  render(<ReceiptCapture target={target} onLinked={onLinked} />);
  const file = choose();
  expect(
    await screen.findByText('Recibo guardado en Documents y vinculado.'),
  ).toBeTruthy();
  expect(receipts.uploadReceipt).toHaveBeenCalledWith(
    file,
    target,
    expect.any(Function),
  );
  expect(onLinked).toHaveBeenCalledOnce();
});

it('keeps a pending link visible and retries it', async () => {
  receipts.uploadReceipt.mockResolvedValue({
    target: 'document',
    link: {
      ...target,
      status: 'pending',
      pendingId: 'pending-1',
      reason: 'failed',
    },
  });
  receipts.retryReceiptLink.mockResolvedValue({ ...target, status: 'linked' });
  const onLinked = vi.fn();
  render(<ReceiptCapture target={target} onLinked={onLinked} />);
  choose();
  expect(
    await screen.findByText(/falta vincularlo\. No se pudo vincular/),
  ).toBeTruthy();
  expect(onLinked).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar vínculo' }));
  expect(
    await screen.findByText('Recibo guardado en Documents y vinculado.'),
  ).toBeTruthy();
  expect(receipts.retryReceiptLink).toHaveBeenCalledWith('pending-1');
  expect(onLinked).toHaveBeenCalledOnce();
});

it('queues native receipts with their record and follows the queue', async () => {
  native.isNative.mockReturnValue(true);
  native.capturePhoto.mockResolvedValue({
    file: {
      uri: 'content://receipt',
      name: 'recibo.jpg',
      mimeType: 'image/jpeg',
      size: 10,
    },
  });
  native.enqueue.mockResolvedValue({ ids: ['transfer-1'] });
  native.list.mockResolvedValue({
    items: [{ id: 'transfer-1', status: 'uploading' }],
  });
  const onLinked = vi.fn();
  render(<ReceiptCapture target={target} onLinked={onLinked} />);
  fireEvent.click(screen.getByRole('button', { name: 'Fotografiar recibo' }));
  expect(await screen.findByText(/se vinculará al terminar/)).toBeTruthy();
  expect(native.enqueue).toHaveBeenCalledWith({
    items: [
      expect.objectContaining({
        target: 'document',
        source: 'capture',
        link: target,
      }),
    ],
  });
  native.list.mockResolvedValue({
    items: [
      {
        id: 'transfer-1',
        status: 'completed',
        link: { ...target, status: 'linked' },
      },
    ],
  });
  native.listener?.();
  expect(
    await screen.findByText('Recibo guardado en Documents y vinculado.'),
  ).toBeTruthy();
  expect(onLinked).toHaveBeenCalledOnce();
});
