package dev.photos.starter.session;

import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import dev.photos.starter.core.Background;
import dev.photos.starter.core.CodedException;
import dev.photos.starter.core.Instants;
import dev.photos.starter.core.NetErrors;
import dev.photos.starter.core.Origins;
import dev.photos.starter.notify.ReminderSync;
import org.json.JSONObject;

@CapacitorPlugin(name = "SecureSession")
public class SecureSessionPlugin extends Plugin {
    private SessionStore store() {
        return SessionStore.get(getContext());
    }

    @PluginMethod
    public void read(PluginCall call) {
        try {
            String token = store().readToken();
            call.resolve(new JSObject().put("token", token == null ? JSONObject.NULL : token));
        } catch (Exception error) {
            call.reject("No se pudo leer la sesión segura", "SECURE_STORAGE_READ");
        }
    }

    @PluginMethod
    public void write(PluginCall call) {
        String token = call.getString("token");
        if (token == null || !token.matches(TokenVault.TOKEN_PATTERN)) {
            call.reject("Formato de sesión inválido", "SECURE_STORAGE_INPUT");
            return;
        }
        try {
            store().writeToken(token);
            // A new sign-in: reminders of the previous session go, the background sync starts for this one.
            ReminderSync.onLogin(getContext());
            call.resolve();
        } catch (Exception error) {
            call.reject("No se pudo proteger la sesión", "SECURE_STORAGE_WRITE");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        ReminderSync.reset(getContext());
        if (store().removeToken()) call.resolve();
        else call.reject("No se pudo borrar la sesión", "SECURE_STORAGE_DELETE");
    }

    @PluginMethod
    public void setServer(PluginCall call) {
        String origin;
        try {
            origin = Origins.normalize(call.getString("origin"));
        } catch (IllegalArgumentException error) {
            call.reject("El servidor debe ser una dirección https sin ruta", NetErrors.INVALID);
            return;
        }
        String fixed = ServerChange.fixedOrigin();
        if (fixed != null && !fixed.equals(origin)) {
            call.reject("Esta aplicación solo se conecta a " + fixed, NetErrors.INVALID);
            return;
        }
        Background.run(() -> {
            // Pending uploads and backup state belong to the previous server.
            ServerChange.apply(getContext(), origin);
            call.resolve();
        });
    }

    @PluginMethod
    public void getServer(PluginCall call) {
        String fixed = ServerChange.fixedOrigin();
        if (fixed != null) {
            Background.run(() -> {
                ServerChange.adoptFixed(getContext());
                call.resolve(new JSObject().put("origin", fixed).put("fixed", true));
            });
            return;
        }
        String origin = store().getServer();
        call.resolve(new JSObject().put("origin", origin == null ? JSONObject.NULL : origin).put("fixed", false));
    }

    @PluginMethod
    public void refresh(PluginCall call) {
        Background.run(() -> {
            try {
                SessionStore.Access access = store().refresh();
                call.resolve(
                    new JSObject().put("accessToken", access.token).put("expiresAt", Instants.toIso(access.expiresAt))
                );
            } catch (CodedException error) {
                call.reject(error.getMessage(), error.getCode());
            }
        });
    }

    @PluginMethod
    public void setBiometricLock(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        if (enabled && !AppLock.isAvailable(getContext())) {
            call.reject("Configura un bloqueo de pantalla en el dispositivo", NetErrors.UNAVAILABLE);
            return;
        }
        AppLock.setEnabled(getContext(), enabled);
        call.resolve();
    }

    @PluginMethod
    public void getLockState(PluginCall call) {
        call.resolve(lockState());
    }

    @PluginMethod
    public void unlock(PluginCall call) {
        if (!AppLock.isLocked(getContext())) {
            call.resolve(new JSObject().put("unlocked", true));
            return;
        }
        String reason = call.getString("reason", "Desbloquea Photos");
        getActivity().runOnUiThread(() -> authenticate(call, reason));
    }

    private void authenticate(PluginCall call, String reason) {
        BiometricPrompt.AuthenticationCallback callback = new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                AppLock.markUnlocked();
                notifyLockState();
                call.resolve(new JSObject().put("unlocked", true));
            }

            @Override
            public void onAuthenticationError(int code, CharSequence message) {
                boolean cancelled =
                    code == BiometricPrompt.ERROR_USER_CANCELED ||
                    code == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                    code == BiometricPrompt.ERROR_CANCELED;
                call.reject(String.valueOf(message), cancelled ? NetErrors.CANCELLED : NetErrors.UNAVAILABLE);
            }
        };
        try {
            BiometricPrompt prompt = new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()), callback);
            prompt.authenticate(
                new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(reason == null || reason.trim().isEmpty() ? "Desbloquea Photos" : reason)
                    .setAllowedAuthenticators(AppLock.authenticators())
                    .build()
            );
        } catch (RuntimeException error) {
            call.reject("No se pudo mostrar el desbloqueo", NetErrors.UNAVAILABLE);
        }
    }

    private JSObject lockState() {
        return new JSObject()
            .put("available", AppLock.isAvailable(getContext()))
            .put("enabled", AppLock.isEnabled(getContext()))
            .put("locked", AppLock.isLocked(getContext()));
    }

    private void notifyLockState() {
        notifyListeners("lockStateChange", lockState());
    }

    @Override
    protected void handleOnStop() {
        AppLock.onBackground();
    }

    @Override
    protected void handleOnStart() {
        if (AppLock.onForeground(getContext())) notifyLockState();
    }
}
