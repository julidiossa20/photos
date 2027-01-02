package dev.photos.starter.session;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Refresh tokens encrypted with an AES-GCM key that never leaves the Android Keystore. */
final class TokenVault {
    static final String TOKEN_PATTERN = "[A-Za-z0-9_-]{43}";
    private static final String PROVIDER = "AndroidKeyStore";
    private static final String ALIAS = "photos.refresh.v1";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final File directory;

    TokenVault(Context context) {
        directory = context.getNoBackupFilesDir();
    }

    String read(String name) throws IOException, GeneralSecurityException {
        AtomicFile file = file(name);
        if (!exists(file)) return null;
        byte[] data = file.readFully();
        if (data.length != IV_BYTES + 43 + TAG_BITS / 8) throw new IOException("Invalid session file");
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(TAG_BITS, Arrays.copyOf(data, IV_BYTES)));
        byte[] token = cipher.doFinal(data, IV_BYTES, data.length - IV_BYTES);
        try {
            return new String(token, StandardCharsets.US_ASCII);
        } finally {
            Arrays.fill(token, (byte) 0);
        }
    }

    void write(String name, String token) throws IOException, GeneralSecurityException {
        if (token == null || !token.matches(TOKEN_PATTERN)) throw new IllegalArgumentException("Invalid token");
        AtomicFile file = file(name);
        FileOutputStream output = null;
        byte[] plain = token.getBytes(StandardCharsets.US_ASCII);
        try {
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            byte[] iv = cipher.getIV();
            if (iv.length != IV_BYTES) throw new IOException("Unexpected IV size");
            byte[] encrypted = cipher.doFinal(plain);
            output = file.startWrite();
            output.write(iv);
            output.write(encrypted);
            output.getFD().sync();
            file.finishWrite(output);
            output = null;
        } finally {
            if (output != null) file.failWrite(output);
            Arrays.fill(plain, (byte) 0);
        }
    }

    /** Deletes the token and returns whether nothing remains on disk. */
    boolean delete(String name) {
        AtomicFile file = file(name);
        file.delete();
        return !exists(file);
    }

    private AtomicFile file(String name) {
        return new AtomicFile(new File(directory, name));
    }

    private static boolean exists(AtomicFile file) {
        File base = file.getBaseFile();
        return base.exists() || new File(base.getPath() + ".bak").exists();
    }

    private static SecretKey key(boolean create) throws IOException, GeneralSecurityException {
        KeyStore keys = KeyStore.getInstance(PROVIDER);
        keys.load(null);
        if (keys.containsAlias(ALIAS)) return (SecretKey) keys.getKey(ALIAS, null);
        if (!create) throw new IOException("Session key unavailable");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER);
        generator.init(
            new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .setKeySize(256)
                .build()
        );
        return generator.generateKey();
    }
}
