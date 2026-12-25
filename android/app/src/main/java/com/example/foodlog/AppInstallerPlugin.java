package com.example.foodlog;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Downloads a new app file and opens Android's installer, so the only step left is tapping Install.
 * Android keeps all app data when an update is signed with the same key.
 */
@CapacitorPlugin(name = "AppInstaller")
public class AppInstallerPlugin extends Plugin {

    private static final int TIMEOUT_MS = 30000;

    @PluginMethod
    public void install(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("The update address is not valid");
            return;
        }
        new Thread(() -> {
            try {
                File apk = download(url);
                open(apk, call);
            } catch (Exception e) {
                call.reject("The download failed: " + e.getMessage());
            }
        }).start();
    }

    /** The new app file goes to a temporary name first, so a failed download can never be installed. */
    private File download(String address) throws IOException {
        File folder = new File(getContext().getCacheDir(), "updates");
        if (!folder.exists() && !folder.mkdirs()) throw new IOException("no room for the update");
        File partial = new File(folder, "food-log.part");
        File finished = new File(folder, "food-log.apk");

        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        connection.setInstanceFollowRedirects(true);
        int status = connection.getResponseCode();
        if (status != HttpURLConnection.HTTP_OK) throw new IOException("the server said " + status);

        long total = connection.getContentLengthLong();
        long received = 0;
        int lastPercent = -1;
        try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(partial)) {
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = in.read(buffer)) != -1) {
                out.write(buffer, 0, count);
                received += count;
                int percent = total > 0 ? (int) (received * 100 / total) : 0;
                if (percent != lastPercent) {
                    lastPercent = percent;
                    JSObject progress = new JSObject();
                    progress.put("percent", percent);
                    notifyListeners("progress", progress);
                }
            }
        } finally {
            connection.disconnect();
        }
        if (total > 0 && received != total) throw new IOException("the download stopped early");
        if (finished.exists() && !finished.delete()) throw new IOException("the old download is in the way");
        if (!partial.renameTo(finished)) throw new IOException("the file could not be saved");
        return finished;
    }

    private void open(File apk, PluginCall call) {
        JSObject result = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getContext().getPackageManager().canRequestPackageInstalls()) {
            // Android asks once whether this app may install its own updates.
            Intent allow = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            allow.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(allow);
            result.put("needsPermission", true);
            call.resolve(result);
            return;
        }
        Uri file = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(file, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(install);
        result.put("needsPermission", false);
        call.resolve(result);
    }
}
