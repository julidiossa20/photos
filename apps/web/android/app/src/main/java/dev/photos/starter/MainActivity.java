package dev.photos.starter;

import android.os.Bundle;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import dev.photos.starter.backup.PhotosBackupPlugin;
import dev.photos.starter.device.PhotosDevicePlugin;
import dev.photos.starter.files.PhotosFilesPlugin;
import dev.photos.starter.notify.PhotosNotificationsPlugin;
import dev.photos.starter.session.SecureSessionPlugin;
import dev.photos.starter.transfer.PhotosTransferPlugin;
import dev.photos.starter.update.PhotosUpdatePlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(SecureSessionPlugin.class);
        registerPlugin(PhotosDevicePlugin.class);
        registerPlugin(PhotosFilesPlugin.class);
        registerPlugin(PhotosTransferPlugin.class);
        registerPlugin(PhotosBackupPlugin.class);
        registerPlugin(PhotosNotificationsPlugin.class);
        registerPlugin(PhotosUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        if (bridge != null) bridge.setWebViewClient(new SpaWebViewClient(bridge));
    }
}