package dev.photos.starter;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

@CapacitorPlugin(name = "SecureSession")
public class SecureSessionPlugin extends Plugin {
    private static final String PROVIDER = "AndroidKeyStore";
    private static final String ALIAS = "photos.refresh.v1";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private AtomicFile storage() {
        return new AtomicFile(new File(getContext().getNoBackupFilesDir(), "refresh.v1"));
    }

    private SecretKey key(boolean create) throws Exception {
        KeyStore keys = KeyStore.getInstance(PROVIDER);
        keys.load(null);
        if (keys.containsAlias(ALIAS)) return (SecretKey) keys.getKey(ALIAS, null);
        if (!create) throw new IOException("Session key unavailable");

        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER);
        generator.init(new KeyGenParameterSpec.Builder(
            ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .setKeySize(256)
            .build());
        return generator.generateKey();
    }

    @PluginMethod
    public synchronized void read(PluginCall call) {
        try {
            AtomicFile file = storage();
            JSObject result = new JSObject();
            if (!file.getBaseFile().exists() && !new File(file.getBaseFile() + ".bak").exists()) {
                result.put("token", JSONObject.NULL);
            } else {
                byte[] data = file.readFully();
                if (data.length != IV_BYTES + 43 + TAG_BITS / 8) throw new IOException("Invalid session file");
                Cipher cipher = Cipher.getInstance(CIPHER);
                cipher.init(Cipher.DECRYPT_MODE, key(false),
                    new GCMParameterSpec(TAG_BITS, Arrays.copyOf(data, IV_BYTES)));
                byte[] token = cipher.doFinal(data, IV_BYTES, data.length - IV_BYTES);
                result.put("token", new String(token, StandardCharsets.US_ASCII));
                Arrays.fill(token, (byte) 0);
            }
            call.resolve(result);
        } catch (Exception error) {
            call.reject("No se pudo leer la sesión segura", "SECURE_STORAGE_READ");
        }
    }

    @PluginMethod
    public synchronized void write(PluginCall call) {
        String token = call.getString("token");
        if (token == null || !token.matches("[A-Za-z0-9_-]{43}")) {
            call.reject("Formato de sesión inválido", "SECURE_STORAGE_INPUT");
            return;
        }
        AtomicFile file = storage();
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
            call.resolve();
        } catch (Exception error) {
            if (output != null) file.failWrite(output);
            call.reject("No se pudo proteger la sesión", "SECURE_STORAGE_WRITE");
        } finally {
            Arrays.fill(plain, (byte) 0);
        }
    }

    @PluginMethod
    public synchronized void remove(PluginCall call) {
        File base = storage().getBaseFile();
        storage().delete();
        if (base.exists() || new File(base + ".bak").exists()) {
            call.reject("No se pudo borrar la sesión", "SECURE_STORAGE_DELETE");
            return;
        }
        call.resolve();
    }
}
