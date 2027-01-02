package dev.photos.starter.files;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.media.ExifInterface;
import android.net.Uri;
import dev.photos.starter.core.AppDirs;
import dev.photos.starter.core.PdfWriter;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.List;
import java.util.UUID;

/** Turns captured page images into one PDF with JPEG-compressed pages, decoding one page at a time. */
final class PdfBuilder {
    static final int MAX_PIXELS = 2000;
    static final int JPEG_QUALITY = 85;

    private PdfBuilder() {}

    static File build(Context context, List<Uri> pages, String fileName) throws IOException {
        File target = LocalFiles.newOutboxFile(context, fileName);
        File work = new File(AppDirs.work(context), UUID.randomUUID() + ".jpg");
        boolean done = false;
        try (OutputStream output = new FileOutputStream(target); PdfWriter pdf = new PdfWriter(output)) {
            for (Uri page : pages) {
                int[] size = writePageJpeg(context, page, work);
                try (InputStream jpeg = new FileInputStream(work)) {
                    pdf.addJpegPage(jpeg, work.length(), size[0], size[1]);
                }
            }
            pdf.finish();
            done = true;
        } finally {
            work.delete();
            if (!done) LocalFiles.deleteOutboxFile(context, LocalFiles.providerUri(context, target));
        }
        return target;
    }

    /** Decodes a downsampled, upright, opaque page and stores it as JPEG; returns its pixel size. */
    private static int[] writePageJpeg(Context context, Uri page, File output) throws IOException {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        try (InputStream input = LocalFiles.open(context, page)) {
            BitmapFactory.decodeStream(input, null, bounds);
        }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw new IOException("Not an image");

        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (options.inSampleSize * 2) >= MAX_PIXELS) {
            options.inSampleSize *= 2;
        }
        Bitmap decoded;
        try (InputStream input = LocalFiles.open(context, page)) {
            decoded = BitmapFactory.decodeStream(input, null, options);
        }
        if (decoded == null) throw new IOException("Not an image");

        int rotation = rotation(context, page);
        float scale = Math.min(1f, (float) MAX_PIXELS / Math.max(decoded.getWidth(), decoded.getHeight()));
        Matrix matrix = new Matrix();
        matrix.postScale(scale, scale);
        matrix.postRotate(rotation);
        int scaledWidth = Math.max(1, Math.round(decoded.getWidth() * scale));
        int scaledHeight = Math.max(1, Math.round(decoded.getHeight() * scale));
        boolean sideways = rotation == 90 || rotation == 270;
        int width = sideways ? scaledHeight : scaledWidth;
        int height = sideways ? scaledWidth : scaledHeight;

        Bitmap page2 = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        try {
            Canvas canvas = new Canvas(page2);
            canvas.drawColor(Color.WHITE);
            // Rotate around the origin, then move the result back into the visible area.
            if (rotation == 90) matrix.postTranslate(width, 0);
            else if (rotation == 180) matrix.postTranslate(width, height);
            else if (rotation == 270) matrix.postTranslate(0, height);
            canvas.drawBitmap(decoded, matrix, new Paint(Paint.FILTER_BITMAP_FLAG));
            decoded.recycle();
            try (OutputStream jpeg = new FileOutputStream(output)) {
                if (!page2.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, jpeg)) throw new IOException("JPEG failed");
            }
        } finally {
            page2.recycle();
        }
        return new int[] { width, height };
    }

    private static int rotation(Context context, Uri page) {
        try (InputStream input = LocalFiles.open(context, page)) {
            int orientation = new ExifInterface(input).getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            );
            if (orientation == ExifInterface.ORIENTATION_ROTATE_90) return 90;
            if (orientation == ExifInterface.ORIENTATION_ROTATE_180) return 180;
            if (orientation == ExifInterface.ORIENTATION_ROTATE_270) return 270;
        } catch (IOException | RuntimeException ignored) {
            // Images without EXIF stay as decoded.
        }
        return 0;
    }
}
