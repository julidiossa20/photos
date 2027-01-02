package dev.photos.starter.session;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;
import androidx.biometric.BiometricManager;

/** Local app lock state: locked on cold start and after five minutes in the background. */
public final class AppLock {
    public static final long BACKGROUND_LIMIT = 5 * 60_000L;
    private static final String KEY_ENABLED = "biometricLock";
    private static volatile boolean locked = true;
    private static volatile long backgroundSince = -1;

    private AppLock() {}

    public static int authenticators() {
        // BIOMETRIC_STRONG combined with DEVICE_CREDENTIAL is only supported from Android 11.
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
            ? BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL
            : BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    }

    public static boolean isAvailable(Context context) {
        if (BiometricManager.from(context).canAuthenticate(authenticators()) == BiometricManager.BIOMETRIC_SUCCESS) {
            return true;
        }
        KeyguardManager keyguard = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        return keyguard != null && keyguard.isDeviceSecure();
    }

    public static boolean isEnabled(Context context) {
        return prefs(context).getBoolean(KEY_ENABLED, false);
    }

    public static void setEnabled(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_ENABLED, enabled).apply();
        locked = false;
    }

    /** The lock only applies when enabled and the device still has a screen lock to verify. */
    public static boolean isLocked(Context context) {
        return locked && isEnabled(context) && isAvailable(context);
    }

    public static void markUnlocked() {
        locked = false;
    }

    public static void onBackground() {
        backgroundSince = SystemClock.elapsedRealtime();
    }

    /** Returns true when returning to the foreground locked the app. */
    public static boolean onForeground(Context context) {
        long since = backgroundSince;
        backgroundSince = -1;
        if (since >= 0 && SystemClock.elapsedRealtime() - since >= BACKGROUND_LIMIT && isEnabled(context) && !locked) {
            locked = true;
            return true;
        }
        return false;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(SessionStore.PREFS, Context.MODE_PRIVATE);
    }
}
