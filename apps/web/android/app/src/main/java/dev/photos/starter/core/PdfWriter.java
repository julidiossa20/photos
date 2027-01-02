package dev.photos.starter.core;

import java.io.Closeable;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Minimal PDF 1.4 writer that embeds already compressed JPEG pages (DCTDecode), one per A4 page.
 * Android's PdfDocument re-encodes bitmaps losslessly, which makes scanned documents very large.
 */
public final class PdfWriter implements Closeable {
    public static final float A4_SHORT = 595f;
    public static final float A4_LONG = 842f;
    public static final float MARGIN = 18f;

    private final CountingStream out;
    private final List<Long> offsets = new ArrayList<>();
    private final List<Integer> pageObjects = new ArrayList<>();
    private boolean finished;

    public PdfWriter(OutputStream target) throws IOException {
        out = new CountingStream(target);
        out.write("%PDF-1.4\n%".getBytes(StandardCharsets.US_ASCII));
        out.write(new byte[] { (byte) 0xE2, (byte) 0xE3, (byte) 0xCF, (byte) 0xD3, '\n' });
        offsets.add(0L); // catalog, written at the end
        offsets.add(0L); // page tree, written at the end
    }

    /** Adds a page holding the JPEG stream of exactly {@code length} bytes, centered and scaled to fit. */
    public void addJpegPage(InputStream jpeg, long length, int widthPx, int heightPx) throws IOException {
        if (finished || widthPx <= 0 || heightPx <= 0 || length <= 0) throw new IllegalArgumentException("Invalid page");
        boolean landscape = widthPx > heightPx;
        float pageWidth = landscape ? A4_LONG : A4_SHORT;
        float pageHeight = landscape ? A4_SHORT : A4_LONG;
        float scale = Math.min((pageWidth - 2 * MARGIN) / widthPx, (pageHeight - 2 * MARGIN) / heightPx);
        float drawWidth = widthPx * scale;
        float drawHeight = heightPx * scale;
        float x = (pageWidth - drawWidth) / 2;
        float y = (pageHeight - drawHeight) / 2;

        int pageObject = offsets.size() + 1;
        int contentObject = pageObject + 1;
        int imageObject = pageObject + 2;
        pageObjects.add(pageObject);

        begin(pageObject);
        ascii(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + num(pageWidth) + " " + num(pageHeight) + "]" +
            " /Resources << /XObject << /Im0 " + imageObject + " 0 R >> >> /Contents " + contentObject + " 0 R >>\nendobj\n"
        );

        byte[] content = ("q " + num(drawWidth) + " 0 0 " + num(drawHeight) + " " + num(x) + " " + num(y) + " cm /Im0 Do Q")
            .getBytes(StandardCharsets.US_ASCII);
        begin(contentObject);
        ascii("<< /Length " + content.length + " >>\nstream\n");
        out.write(content);
        ascii("\nendstream\nendobj\n");

        begin(imageObject);
        ascii(
            "<< /Type /XObject /Subtype /Image /Width " + widthPx + " /Height " + heightPx +
            " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + length + " >>\nstream\n"
        );
        byte[] buffer = new byte[64 * 1024];
        long copied = 0;
        for (int read; (read = jpeg.read(buffer)) != -1; ) {
            copied += read;
            if (copied > length) throw new IOException("JPEG longer than declared");
            out.write(buffer, 0, read);
        }
        if (copied != length) throw new IOException("JPEG shorter than declared");
        ascii("\nendstream\nendobj\n");
    }

    public int pageCount() {
        return pageObjects.size();
    }

    /** Writes catalog, page tree, cross-reference table and trailer. */
    public void finish() throws IOException {
        if (finished) return;
        if (pageObjects.isEmpty()) throw new IllegalStateException("PDF without pages");
        finished = true;
        begin(1);
        ascii("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
        StringBuilder kids = new StringBuilder();
        for (int page : pageObjects) kids.append(page).append(" 0 R ");
        begin(2);
        ascii("<< /Type /Pages /Kids [" + kids.toString().trim() + "] /Count " + pageObjects.size() + " >>\nendobj\n");

        long xref = out.count;
        StringBuilder table = new StringBuilder("xref\n0 ").append(offsets.size() + 1).append("\n0000000000 65535 f \n");
        for (long offset : offsets) table.append(String.format(Locale.ROOT, "%010d 00000 n \n", offset));
        table.append("trailer\n<< /Size ").append(offsets.size() + 1).append(" /Root 1 0 R >>\nstartxref\n")
            .append(xref).append("\n%%EOF\n");
        ascii(table.toString());
        out.flush();
    }

    @Override
    public void close() throws IOException {
        out.close();
    }

    private void begin(int objectNumber) throws IOException {
        while (offsets.size() < objectNumber) offsets.add(0L);
        offsets.set(objectNumber - 1, out.count);
        ascii(objectNumber + " 0 obj\n");
    }

    private void ascii(String text) throws IOException {
        out.write(text.getBytes(StandardCharsets.US_ASCII));
    }

    private static String num(float value) {
        return String.format(Locale.ROOT, "%.2f", value);
    }

    private static final class CountingStream extends FilterOutputStream {
        long count;

        CountingStream(OutputStream target) {
            super(target);
        }

        @Override
        public void write(int value) throws IOException {
            out.write(value);
            count++;
        }

        @Override
        public void write(byte[] bytes, int offset, int length) throws IOException {
            out.write(bytes, offset, length);
            count += length;
        }
    }
}
