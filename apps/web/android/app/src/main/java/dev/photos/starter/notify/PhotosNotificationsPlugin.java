package dev.photos.starter.notify;

import android.Manifest;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import dev.photos.starter.core.Background;
import dev.photos.starter.core.CodedException;
import dev.photos.starter.core.NetErrors;
import java.io.IOException;

/** Notification permission, categories and locally scheduled reminders. */
@CapacitorPlugin(
    name = "PhotosNotifications",
    permissions = {
        @Permission(alias = PhotosNotificationsPlugin.ALIAS, strings = { Manifest.permission.POST_NOTIFICATIONS }),
    }
)
public class PhotosNotificationsPlugin extends Plugin {
    static final String ALIAS = "notifications";

    @Override
    public void load() {
        Notifier.ensureChannels(getContext());
        Background.run(() -> ReminderSync.resumeIfSignedIn(getContext()));
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        call.resolve(granted());
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || Notifier.hasPermission(getContext())) {
            call.resolve(granted());
            return;
        }
        requestPermissionForAlias(ALIAS, call, "notificationPermission");
    }

    @PermissionCallback
    private void notificationPermission(PluginCall call) {
        call.resolve(granted());
    }

    @PluginMethod
    public void setCategories(PluginCall call) {
        Notifier.setCategories(getContext(), call.getData());
        call.resolve();
    }

    @PluginMethod
    public void syncReminders(PluginCall call) {
        try {
            Reminders.sync(getContext(), call.getArray("reminders"));
            call.resolve();
        } catch (IOException error) {
            call.reject("No se pudieron guardar los recordatorios", NetErrors.UNAVAILABLE, error);
        }
    }

    /** Reads the Home reminder feed now; resolves with the sync status or rejects with a shared error code. */
    @PluginMethod
    public void syncNow(PluginCall call) {
        Background.run(() -> {
            try {
                ReminderSync.run(getContext());
                call.resolve(ReminderSync.status(getContext()));
            } catch (CodedException error) {
                call.reject(error.getMessage(), error.getCode());
            }
        });
    }

    @PluginMethod
    public void getSyncStatus(PluginCall call) {
        Background.run(() -> call.resolve(ReminderSync.status(getContext())));
    }

    private JSObject granted() {
        return new JSObject().put("granted", Notifier.hasPermission(getContext()));
    }
}
