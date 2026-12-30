package __PACKAGE__;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.util.Size;
import android.view.View;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private ActivityResultLauncher<String[]> permissionLauncher;
    private ActivityResultLauncher<Intent> screenCaptureLauncher;
    private PermissionRequest pendingWebPermissionRequest;
    private String pendingGeoOrigin = null;
    private GeolocationPermissions.Callback pendingGeoCallback = null;
    private String pendingJsMode = null;
    private final ExecutorService attachExecutor = Executors.newSingleThreadExecutor();
    private final Map<String, InputStream> openFileStreams = new ConcurrentHashMap<>();
    private final LunaUpdaterBridge updaterBridge = new LunaUpdaterBridge();
    private volatile String pendingUpdateTrigger = null;
    private AudioManager lunaAudioManager = null;
    private AudioDeviceCallback lunaAudioDeviceCallback = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(LunaTgCallsPlugin.class);
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setNavigationBarColor(Color.parseColor("#050507"));
        getWindow().setStatusBarColor(Color.parseColor("#050507"));
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#050507"));

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets systemBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                int bottomInset = Math.max(systemBars.bottom, ime.bottom);
                view.setPadding(systemBars.left, systemBars.top, systemBars.right, bottomInset);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        permissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            this::handlePermissionsResult
        );

        screenCaptureLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    try {
                        Intent serviceIntent = new Intent(this, ScreenCaptureService.class);
                        serviceIntent.setAction(ScreenCaptureService.ACTION_START);
                        serviceIntent.putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, result.getResultCode());
                        serviceIntent.putExtra(ScreenCaptureService.EXTRA_RESULT_DATA, result.getData());
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            ContextCompat.startForegroundService(this, serviceIntent);
                        } else {
                            startService(serviceIntent);
                        }
                    } catch (Throwable t) {
                        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-screen-share-result', { detail: { granted: false, reason: 'foreground_error' } }));");
                    }
                } else {
                    dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-screen-share-result', { detail: { granted: false, reason: 'cancelled' } }));");
                }
            }
        );

        ScreenCaptureService.setStartListener(new ScreenCaptureService.StartListener() {
            @Override
            public void onScreenCaptureStarted(int width, int height) {
                dispatchJsEvent(
                    "window.dispatchEvent(new CustomEvent('luna-screen-share-result', { detail: { granted: true, width: "
                        + width + ", height: " + height + " } }));"
                );
            }

            @Override
            public void onScreenCaptureFailed(String reason) {
                dispatchJsEvent(
                    "window.dispatchEvent(new CustomEvent('luna-screen-share-result', { detail: { granted: false, reason: '"
                        + sanitizeJsToken(reason) + "' } }));"
                );
            }
        });

        ScreenCaptureService.setStopListener(reason ->
            dispatchJsEvent(
                "window.dispatchEvent(new CustomEvent('luna-screen-share-stopped', { detail: { reason: '"
                    + sanitizeJsToken(reason) + "' } }));"
            )
        );

        LunaMediaService.setActionListener((action, positionMs) ->
            dispatchJsEvent(
                "window.dispatchEvent(new CustomEvent('luna-media-action', { detail: { action: '"
                    + sanitizeJsToken(action) + "', positionMs: " + positionMs + " } }));"
            )
        );

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(new LunaPermissionsBridge(), "LunaPermissions");
            webView.addJavascriptInterface(new LunaAttachBridge(), "LunaAttach");
            webView.addJavascriptInterface(new LunaScreenShareBridge(), "LunaScreenShare");
            webView.addJavascriptInterface(updaterBridge, "LunaUpdater");
            webView.addJavascriptInterface(new LunaThemeBridge(), "LunaTheme");
            webView.addJavascriptInterface(new LunaMediaBridge(), "LunaMedia");
            webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> handleWebPermissionRequest(request));
                }

                @Override
                public void onGeolocationPermissionsShowPrompt(
                    final String origin,
                    final GeolocationPermissions.Callback callback
                ) {
                    runOnUiThread(() -> handleWebGeolocationRequest(origin, callback));
                }
            });
        }

        registerAudioOutputMonitor();
        handleIncomingUpdateIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingUpdateIntent(intent);
    }

    private void handleIncomingUpdateIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Uri data = intent.getData();
        if (!Intent.ACTION_VIEW.equals(action) || data == null) return;

        String scheme = data.getScheme() != null ? data.getScheme().toLowerCase() : "";
        String host = data.getHost() != null ? data.getHost().toLowerCase() : "";
        String mime = intent.getType() != null ? intent.getType().toLowerCase() : "";
        String path = data.getPath() != null ? data.getPath().toLowerCase() : "";

        // Clear intent action/data so rotating the device doesn't re-trigger update
        intent.setAction(null);
        intent.setData(null);

        if ("lunagram".equals(scheme) && ("update".equals(host) || path.startsWith("/update"))) {
            pendingUpdateTrigger = "{\"type\":\"deeplink\"}";
            dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-update-deeplink'));");
            return;
        }

        boolean isApkMime = "application/vnd.android.package-archive".equals(mime);
        boolean isApkPath = path.endsWith(".apk");
        if (("content".equals(scheme) || "file".equals(scheme)) && (isApkMime || isApkPath)) {
            updaterBridge.stageAndInstallExternalApk(data);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-permissions-resume'));");
    }

    @Override
    public void onDestroy() {
        ScreenCaptureService.setStartListener(null);
        ScreenCaptureService.setStopListener(null);
        LunaMediaService.setActionListener(null);
        unregisterAudioOutputMonitor();
        if (isFinishing()) {
            stopScreenCaptureServiceIfRunning();
            stopMediaServiceIfRunning();
        }
        for (InputStream in : openFileStreams.values()) {
            try {
                in.close();
            } catch (Throwable ignored) {}
        }
        openFileStreams.clear();
        attachExecutor.shutdownNow();
        super.onDestroy();
    }

    private void stopScreenCaptureServiceIfRunning() {
        try {
            if (ScreenCaptureService.isRunning()) {
                Intent stopIntent = new Intent(this, ScreenCaptureService.class);
                stopIntent.setAction(ScreenCaptureService.ACTION_STOP);
                startService(stopIntent);
            }
        } catch (Throwable ignored) {}
    }

    private void stopMediaServiceIfRunning() {
        try {
            if (LunaMediaService.isRunning()) {
                Intent stopIntent = new Intent(this, LunaMediaService.class);
                stopIntent.setAction(LunaMediaService.ACTION_STOP);
                startService(stopIntent);
            }
        } catch (Throwable ignored) {}
    }

    private static String sanitizeJsToken(String raw) {
        if (raw == null) return "unknown";
        return raw.replaceAll("[^a-zA-Z0-9_-]", "");
    }

    private void handleWebPermissionRequest(final PermissionRequest request) {
        if (request == null) return;
        List<String> neededAndroidPerms = new ArrayList<>();
        for (String res : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    neededAndroidPerms.add(Manifest.permission.CAMERA);
                }
            } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    neededAndroidPerms.add(Manifest.permission.RECORD_AUDIO);
                }
            }
        }

        if (neededAndroidPerms.isEmpty()) {
            request.grant(request.getResources());
            return;
        }

        if (pendingWebPermissionRequest != null) {
            try {
                pendingWebPermissionRequest.deny();
            } catch (Throwable ignored) {}
        }
        pendingWebPermissionRequest = request;
        pendingJsMode = "webview";
        permissionLauncher.launch(neededAndroidPerms.toArray(new String[0]));
    }

    private boolean hasLocationAccess() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void handleWebGeolocationRequest(
        final String origin,
        final GeolocationPermissions.Callback callback
    ) {
        if (callback == null) return;
        if (hasLocationAccess()) {
            callback.invoke(origin, true, false);
            return;
        }
        if (pendingGeoCallback != null) {
            try {
                pendingGeoCallback.invoke(pendingGeoOrigin, false, false);
            } catch (Throwable ignored) {}
        }
        pendingGeoOrigin = origin;
        pendingGeoCallback = callback;
        pendingJsMode = "geo_webview";
        permissionLauncher.launch(new String[] {
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
        });
    }

    private void handlePermissionsResult(Map<String, Boolean> results) {
        boolean allGranted = true;
        boolean anyPermanentlyDenied = false;
        StringBuilder deniedJson = new StringBuilder("[");
        boolean first = true;

        for (Map.Entry<String, Boolean> entry : results.entrySet()) {
            boolean granted = Boolean.TRUE.equals(entry.getValue());
            if (!granted) {
                allGranted = false;
                if (!first) deniedJson.append(",");
                first = false;
                deniedJson.append("\"").append(entry.getKey()).append("\"");
                if (!ActivityCompat.shouldShowRequestPermissionRationale(this, entry.getKey())) {
                    anyPermanentlyDenied = true;
                }
            }
        }
        deniedJson.append("]");

        String mode = pendingJsMode;
        pendingJsMode = null;

        if (pendingWebPermissionRequest != null) {
            final PermissionRequest req = pendingWebPermissionRequest;
            pendingWebPermissionRequest = null;
            List<String> grantable = new ArrayList<>();
            for (String res : req.getResources()) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        grantable.add(res);
                    }
                } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        grantable.add(res);
                    }
                } else {
                    grantable.add(res);
                }
            }
            runOnUiThread(() -> {
                try {
                    if (!grantable.isEmpty()) {
                        req.grant(grantable.toArray(new String[0]));
                    } else {
                        req.deny();
                    }
                } catch (Throwable ignored) {}
            });
        }

        if (pendingGeoCallback != null) {
            final GeolocationPermissions.Callback geoCb = pendingGeoCallback;
            final String geoOrigin = pendingGeoOrigin;
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
            final boolean geoGranted = hasLocationAccess();
            runOnUiThread(() -> {
                try {
                    geoCb.invoke(geoOrigin, geoGranted, false);
                } catch (Throwable ignored) {}
            });
        }

        if ("media".equals(mode)) {
            String script = "window.dispatchEvent(new CustomEvent('luna-media-perm-result', { detail: { granted: "
                + allGranted + ", permanentlyDenied: " + anyPermanentlyDenied + ", denied: " + deniedJson + " } }));";
            dispatchJsEvent(script);
        } else if ("location".equals(mode)) {
            boolean grantedLoc = hasLocationAccess();
            String script = "window.dispatchEvent(new CustomEvent('luna-location-perm-result', { detail: { granted: "
                + grantedLoc + ", permanentlyDenied: " + (!grantedLoc && anyPermanentlyDenied) + " } }));";
            dispatchJsEvent(script);
        } else if ("attach".equals(mode)) {
            boolean hasMedia = hasGalleryAccess();
            boolean partial = hasPartialGalleryAccess();
            boolean hasAudio = hasAudioAccess();
            boolean effectiveGranted = hasMedia || hasAudio;
            String script = "window.dispatchEvent(new CustomEvent('luna-attach-perm-result', { detail: { granted: "
                + effectiveGranted
                + ", hasMedia: " + hasMedia
                + ", hasAudio: " + hasAudio
                + ", partial: " + partial
                + ", permanentlyDenied: " + (!effectiveGranted && anyPermanentlyDenied)
                + " } }));";
            dispatchJsEvent(script);
        } else if ("startup".equals(mode)) {
            String script = "window.dispatchEvent(new CustomEvent('luna-startup-perm-result', { detail: { granted: "
                + allGranted + " } }));";
            dispatchJsEvent(script);
        }
    }

    private boolean hasGalleryAccess() {
        if (Build.VERSION.SDK_INT >= 34) {
            boolean images = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED;
            boolean videos = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_VIDEO) == PackageManager.PERMISSION_GRANTED;
            boolean selected = ContextCompat.checkSelfPermission(this, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED") == PackageManager.PERMISSION_GRANTED;
            return images || videos || selected;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            boolean images = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED;
            boolean videos = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_VIDEO) == PackageManager.PERMISSION_GRANTED;
            return images || videos;
        }
        return ContextCompat.checkSelfPermission(this, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasPartialGalleryAccess() {
        if (Build.VERSION.SDK_INT >= 34) {
            boolean images = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED;
            boolean videos = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_VIDEO) == PackageManager.PERMISSION_GRANTED;
            boolean selected = ContextCompat.checkSelfPermission(this, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED") == PackageManager.PERMISSION_GRANTED;
            return selected && !(images && videos);
        }
        return false;
    }

    private boolean hasAudioAccess() {
        if (Build.VERSION.SDK_INT >= 33) {
            return ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_AUDIO) == PackageManager.PERMISSION_GRANTED;
        }
        return ContextCompat.checkSelfPermission(this, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private void dispatchJsEvent(final String script) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        runOnUiThread(() -> {
            try {
                webView.evaluateJavascript(script, null);
            } catch (Throwable ignored) {}
        });
    }

    private class LunaScreenShareBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public boolean isRunning() {
            return ScreenCaptureService.isRunning();
        }

        @JavascriptInterface
        public int getWidth() {
            return ScreenCaptureService.getCurrentWidth();
        }

        @JavascriptInterface
        public int getHeight() {
            return ScreenCaptureService.getCurrentHeight();
        }

        @JavascriptInterface
        public String getLatestFrame(int lastSeq) {
            return ScreenCaptureService.getLatestFrame(lastSeq);
        }

        @JavascriptInterface
        public void startScreenShare() {
            runOnUiThread(() -> {
                try {
                    MediaProjectionManager mpm =
                        (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                    if (mpm == null) {
                        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-screen-share-result', { detail: { granted: false, reason: 'unavailable' } }));");
                        return;
                    }
                    Intent captureIntent = mpm.createScreenCaptureIntent();
                    screenCaptureLauncher.launch(captureIntent);
                } catch (Throwable t) {
                    dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-screen-share-result', { detail: { granted: false, reason: 'error' } }));");
                }
            });
        }

        @JavascriptInterface
        public void stopScreenShare() {
            runOnUiThread(() -> {
                stopScreenCaptureServiceIfRunning();
                dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-screen-share-stopped', { detail: { reason: 'user' } }));");
            });
        }
    }

    private class LunaThemeBridge {
        @JavascriptInterface
        public void setSystemBars(final String statusHex, final String navHex, final boolean isLight) {
            runOnUiThread(() -> {
                try {
                    int statusColor = Color.parseColor(statusHex != null && !statusHex.isEmpty() ? statusHex : (isLight ? "#F7F8FA" : "#050507"));
                    int navColor = Color.parseColor(navHex != null && !navHex.isEmpty() ? navHex : (isLight ? "#F7F8FA" : "#050507"));
                    getWindow().setStatusBarColor(statusColor);
                    getWindow().setNavigationBarColor(navColor);
                    getWindow().getDecorView().setBackgroundColor(navColor);
                    WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
                    if (controller != null) {
                        controller.setAppearanceLightStatusBars(isLight);
                        controller.setAppearanceLightNavigationBars(isLight);
                    }
                } catch (Throwable ignored) {}
            });
        }
    }

    private class LunaPermissionsBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public void requestStartupPermissions() {
            runOnUiThread(() -> {
                List<String> perms = new ArrayList<>();
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
                    perms.add(Manifest.permission.READ_CONTACTS);
                }
                if (Build.VERSION.SDK_INT >= 33) {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        perms.add(Manifest.permission.POST_NOTIFICATIONS);
                    }
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_MEDIA_IMAGES) != PackageManager.PERMISSION_GRANTED) {
                        perms.add(Manifest.permission.READ_MEDIA_IMAGES);
                    }
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_MEDIA_VIDEO) != PackageManager.PERMISSION_GRANTED) {
                        perms.add(Manifest.permission.READ_MEDIA_VIDEO);
                    }
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_MEDIA_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        perms.add(Manifest.permission.READ_MEDIA_AUDIO);
                    }
                    if (Build.VERSION.SDK_INT >= 34 && ContextCompat.checkSelfPermission(MainActivity.this, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED") != PackageManager.PERMISSION_GRANTED) {
                        perms.add("android.permission.READ_MEDIA_VISUAL_USER_SELECTED");
                    }
                } else {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                        perms.add(Manifest.permission.READ_EXTERNAL_STORAGE);
                    }
                    if (Build.VERSION.SDK_INT <= 29 && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                        perms.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
                    }
                }
                if (perms.isEmpty()) {
                    dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-startup-perm-result', { detail: { granted: true } }));");
                    return;
                }
                pendingJsMode = "startup";
                permissionLauncher.launch(perms.toArray(new String[0]));
            });
        }

        @JavascriptInterface
        public void requestMediaPermissions(final boolean needVideo, final boolean needAudio) {
            runOnUiThread(() -> {
                List<String> perms = new ArrayList<>();
                if (needVideo && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    perms.add(Manifest.permission.CAMERA);
                }
                if (needAudio && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    perms.add(Manifest.permission.RECORD_AUDIO);
                }
                if (perms.isEmpty()) {
                    dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-media-perm-result', { detail: { granted: true, permanentlyDenied: false, denied: [] } }));");
                    return;
                }
                pendingJsMode = "media";
                permissionLauncher.launch(perms.toArray(new String[0]));
            });
        }

        @JavascriptInterface
        public void requestLocationPermissions() {
            runOnUiThread(() -> {
                if (hasLocationAccess()) {
                    dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-location-perm-result', { detail: { granted: true, permanentlyDenied: false } }));");
                    return;
                }
                pendingJsMode = "location";
                permissionLauncher.launch(new String[] {
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                });
            });
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                Uri uri = Uri.fromParts("package", getPackageName(), null);
                intent.setData(uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            });
        }
    }

    private class LunaAttachBridge {
        private List<File> getAllowedStorageRoots() {
            List<File> roots = new ArrayList<>();
            try {
                File primary = Environment.getExternalStorageDirectory();
                if (primary != null) roots.add(primary.getCanonicalFile());
            } catch (Throwable ignored) {}
            try {
                File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (downloads != null) roots.add(downloads.getCanonicalFile());
            } catch (Throwable ignored) {}
            try {
                File[] extDirs = getExternalFilesDirs(null);
                if (extDirs != null) {
                    for (File dir : extDirs) {
                        if (dir == null) continue;
                        String abs = dir.getAbsolutePath();
                        int marker = abs.indexOf("/Android/data/");
                        if (marker > 0) {
                            File volRoot = new File(abs.substring(0, marker));
                            if (volRoot.exists()) {
                                roots.add(volRoot.getCanonicalFile());
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {}
            return roots;
        }

        private boolean isPathAllowed(File candidate) {
            try {
                File canon = candidate.getCanonicalFile();
                String canonPath = canon.getPath();
                for (File root : getAllowedStorageRoots()) {
                    String rootPath = root.getPath();
                    if (canonPath.equals(rootPath) || canonPath.startsWith(rootPath + File.separator)) {
                        return true;
                    }
                }
            } catch (Throwable ignored) {}
            return false;
        }

        private String guessMimeType(String name) {
            if (name == null) return "application/octet-stream";
            int dot = name.lastIndexOf('.');
            if (dot >= 0 && dot < name.length() - 1) {
                String ext = name.substring(dot + 1).toLowerCase();
                String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if (mime != null && !mime.isEmpty()) return mime;
                if ("apk".equals(ext)) return "application/vnd.android.package-archive";
                if ("zip".equals(ext)) return "application/zip";
                if ("rar".equals(ext)) return "application/vnd.rar";
                if ("7z".equals(ext)) return "application/x-7z-compressed";
                if ("pdf".equals(ext)) return "application/pdf";
                if ("mp3".equals(ext)) return "audio/mpeg";
                if ("m4a".equals(ext)) return "audio/mp4";
                if ("ogg".equals(ext)) return "audio/ogg";
                if ("flac".equals(ext)) return "audio/flac";
                if ("wav".equals(ext)) return "audio/wav";
                if ("mp4".equals(ext)) return "video/mp4";
                if ("mkv".equals(ext)) return "video/x-matroska";
            }
            return "application/octet-stream";
        }

        private String encodeThumbBase64(ContentResolver cr, Uri uri, long id, boolean isVideo) {
            Bitmap bmp = null;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    bmp = cr.loadThumbnail(uri, new Size(220, 220), null);
                } else if (isVideo) {
                    bmp = MediaStore.Video.Thumbnails.getThumbnail(
                        cr, id, MediaStore.Video.Thumbnails.MINI_KIND, null
                    );
                } else {
                    bmp = MediaStore.Images.Thumbnails.getThumbnail(
                        cr, id, MediaStore.Images.Thumbnails.MINI_KIND, null
                    );
                }
                if (bmp == null && !isVideo) {
                    BitmapFactory.Options bounds = new BitmapFactory.Options();
                    bounds.inJustDecodeBounds = true;
                    try (InputStream is = cr.openInputStream(uri)) {
                        if (is != null) BitmapFactory.decodeStream(is, null, bounds);
                    }
                    int sample = 1;
                    int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                    while (maxDim / sample > 320) sample *= 2;
                    BitmapFactory.Options opts = new BitmapFactory.Options();
                    opts.inSampleSize = sample;
                    try (InputStream is = cr.openInputStream(uri)) {
                        if (is != null) bmp = BitmapFactory.decodeStream(is, null, opts);
                    }
                }
                if (bmp == null) return "";
                int maxSide = 220;
                if (bmp.getWidth() > maxSide || bmp.getHeight() > maxSide) {
                    float scale = Math.min((float) maxSide / bmp.getWidth(), (float) maxSide / bmp.getHeight());
                    Bitmap scaled = Bitmap.createScaledBitmap(
                        bmp,
                        Math.max(1, Math.round(bmp.getWidth() * scale)),
                        Math.max(1, Math.round(bmp.getHeight() * scale)),
                        true
                    );
                    if (scaled != bmp) bmp.recycle();
                    bmp = scaled;
                }
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.JPEG, 72, baos);
                return Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            } catch (Throwable ignored) {
                return "";
            } finally {
                if (bmp != null && !bmp.isRecycled()) {
                    try { bmp.recycle(); } catch (Throwable ignored) {}
                }
            }
        }

        private void emitJsonEvent(String eventName, JSONObject payload) {
            dispatchJsEvent(
                "window.dispatchEvent(new CustomEvent("
                    + JSONObject.quote(eventName)
                    + ", { detail: " + payload.toString() + " }));"
            );
        }

        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public boolean hasMediaPermission() {
            return hasGalleryAccess();
        }

        @JavascriptInterface
        public boolean hasPartialMediaAccess() {
            return hasPartialGalleryAccess();
        }

        @JavascriptInterface
        public boolean hasAudioPermission() {
            return hasAudioAccess();
        }

        @JavascriptInterface
        public void requestAttachPermissions(final boolean needAudio) {
            runOnUiThread(() -> {
                List<String> perms = new ArrayList<>();
                if (Build.VERSION.SDK_INT >= 33) {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_MEDIA_IMAGES) != PackageManager.PERMISSION_GRANTED) {
                        perms.add(Manifest.permission.READ_MEDIA_IMAGES);
                    }
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_MEDIA_VIDEO) != PackageManager.PERMISSION_GRANTED) {
                        perms.add(Manifest.permission.READ_MEDIA_VIDEO);
                    }
                    if (Build.VERSION.SDK_INT >= 34 && ContextCompat.checkSelfPermission(MainActivity.this, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED") != PackageManager.PERMISSION_GRANTED) {
                        perms.add("android.permission.READ_MEDIA_VISUAL_USER_SELECTED");
                    }
                    if (needAudio && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_MEDIA_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        perms.add(Manifest.permission.READ_MEDIA_AUDIO);
                    }
                } else {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                        perms.add(Manifest.permission.READ_EXTERNAL_STORAGE);
                    }
                }
                if (perms.isEmpty()) {
                    try {
                        JSONObject detail = new JSONObject();
                        detail.put("granted", hasGalleryAccess() || hasAudioAccess());
                        detail.put("hasMedia", hasGalleryAccess());
                        detail.put("hasAudio", hasAudioAccess());
                        detail.put("partial", hasPartialGalleryAccess());
                        detail.put("permanentlyDenied", false);
                        emitJsonEvent("luna-attach-perm-result", detail);
                    } catch (Throwable ignored) {}
                    return;
                }
                pendingJsMode = "attach";
                permissionLauncher.launch(perms.toArray(new String[0]));
            });
        }

        @JavascriptInterface
        public String getStorageRoots() {
            JSONArray arr = new JSONArray();
            try {
                File internal = Environment.getExternalStorageDirectory();
                if (internal != null && internal.exists()) {
                    JSONObject o = new JSONObject();
                    o.put("id", "internal");
                    o.put("label", "Внутренняя память");
                    o.put("path", internal.getCanonicalPath());
                    arr.put(o);
                }
            } catch (Throwable ignored) {}
            try {
                File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (downloads != null) {
                    JSONObject o = new JSONObject();
                    o.put("id", "downloads");
                    o.put("label", "Загрузки");
                    o.put("path", downloads.getCanonicalPath());
                    arr.put(o);
                }
            } catch (Throwable ignored) {}
            try {
                File[] extDirs = getExternalFilesDirs(null);
                if (extDirs != null && extDirs.length > 1) {
                    for (int i = 1; i < extDirs.length; i++) {
                        File d = extDirs[i];
                        if (d == null) continue;
                        String abs = d.getAbsolutePath();
                        int marker = abs.indexOf("/Android/data/");
                        if (marker > 0) {
                            File volRoot = new File(abs.substring(0, marker));
                            if (volRoot.exists()) {
                                JSONObject o = new JSONObject();
                                o.put("id", "sdcard_" + i);
                                o.put("label", "SD-карта");
                                o.put("path", volRoot.getCanonicalPath());
                                arr.put(o);
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {}
            return arr.toString();
        }

        @JavascriptInterface
        public void loadGalleryMedia(final String requestId, final int offset, final int limit, final String albumFilter) {
            attachExecutor.execute(() -> {
                JSONObject payload = new JSONObject();
                try {
                    payload.put("requestId", requestId != null ? requestId : "");
                    if (!hasGalleryAccess()) {
                        payload.put("error", "permission_denied");
                        payload.put("items", new JSONArray());
                        payload.put("albums", new JSONArray());
                        payload.put("total", 0);
                        payload.put("hasMore", false);
                        payload.put("partialAccess", false);
                        emitJsonEvent("luna-attach-gallery-result", payload);
                        return;
                    }

                    ContentResolver cr = getContentResolver();
                    List<JSONObject> allMeta = new ArrayList<>();
                    Set<String> albumNames = new LinkedHashSet<>();
                    String filter = (albumFilter != null && !albumFilter.trim().isEmpty()) ? albumFilter.trim() : null;

                    // Query Images
                    queryMediaCollection(cr, MediaStore.Images.Media.EXTERNAL_CONTENT_URI, false, allMeta, albumNames, filter);
                    // Query Videos
                    queryMediaCollection(cr, MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true, allMeta, albumNames, filter);

                    Collections.sort(allMeta, (a, b) -> Long.compare(
                        b.optLong("dateModified", 0L),
                        a.optLong("dateModified", 0L)
                    ));

                    int safeOffset = Math.max(0, offset);
                    int safeLimit = Math.max(1, Math.min(80, limit));
                    int end = Math.min(allMeta.size(), safeOffset + safeLimit);
                    JSONArray pageItems = new JSONArray();
                    for (int i = safeOffset; i < end; i++) {
                        JSONObject item = allMeta.get(i);
                        Uri uri = Uri.parse(item.getString("uri"));
                        long id = item.getLong("numericId");
                        boolean isVideo = "video".equals(item.getString("kind"));
                        item.put("thumbBase64", encodeThumbBase64(cr, uri, id, isVideo));
                        pageItems.put(item);
                    }

                    JSONArray albumsArr = new JSONArray();
                    for (String a : albumNames) albumsArr.put(a);

                    payload.put("items", pageItems);
                    payload.put("albums", albumsArr);
                    payload.put("total", allMeta.size());
                    payload.put("hasMore", end < allMeta.size());
                    payload.put("partialAccess", hasPartialGalleryAccess());
                } catch (Throwable t) {
                    try {
                        payload.put("error", t.getClass().getSimpleName());
                        payload.put("items", new JSONArray());
                        payload.put("albums", new JSONArray());
                        payload.put("total", 0);
                        payload.put("hasMore", false);
                    } catch (Throwable ignored) {}
                }
                emitJsonEvent("luna-attach-gallery-result", payload);
            });
        }

        private void queryMediaCollection(
            ContentResolver cr,
            Uri collection,
            boolean isVideo,
            List<JSONObject> out,
            Set<String> albums,
            String albumFilter
        ) {
            List<String> proj = new ArrayList<>();
            proj.add(MediaStore.MediaColumns._ID);
            proj.add(MediaStore.MediaColumns.DISPLAY_NAME);
            proj.add(MediaStore.MediaColumns.MIME_TYPE);
            proj.add(MediaStore.MediaColumns.SIZE);
            proj.add(MediaStore.MediaColumns.DATE_MODIFIED);
            proj.add(MediaStore.MediaColumns.WIDTH);
            proj.add(MediaStore.MediaColumns.HEIGHT);
            proj.add(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME);
            if (isVideo) {
                proj.add(MediaStore.Video.VideoColumns.DURATION);
            }

            try (Cursor c = cr.query(
                collection,
                proj.toArray(new String[0]),
                null,
                null,
                MediaStore.MediaColumns.DATE_MODIFIED + " DESC"
            )) {
                if (c == null) return;
                int idxId = c.getColumnIndex(MediaStore.MediaColumns._ID);
                int idxName = c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
                int idxMime = c.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
                int idxSize = c.getColumnIndex(MediaStore.MediaColumns.SIZE);
                int idxDate = c.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED);
                int idxW = c.getColumnIndex(MediaStore.MediaColumns.WIDTH);
                int idxH = c.getColumnIndex(MediaStore.MediaColumns.HEIGHT);
                int idxBucket = c.getColumnIndex(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME);
                int idxDur = isVideo ? c.getColumnIndex(MediaStore.Video.VideoColumns.DURATION) : -1;

                int count = 0;
                while (c.moveToNext() && count < 600) {
                    long id = idxId >= 0 ? c.getLong(idxId) : -1L;
                    if (id < 0) continue;
                    String bucket = (idxBucket >= 0 && !c.isNull(idxBucket)) ? c.getString(idxBucket) : "";
                    if (bucket != null && !bucket.trim().isEmpty()) {
                        albums.add(bucket.trim());
                    }
                    if (albumFilter != null && (bucket == null || !albumFilter.equalsIgnoreCase(bucket.trim()))) {
                        continue;
                    }
                    Uri itemUri = ContentUris.withAppendedId(collection, id);
                    String name = (idxName >= 0 && !c.isNull(idxName)) ? c.getString(idxName) : (isVideo ? "video.mp4" : "photo.jpg");
                    String mime = (idxMime >= 0 && !c.isNull(idxMime)) ? c.getString(idxMime) : (isVideo ? "video/mp4" : "image/jpeg");
                    long size = (idxSize >= 0 && !c.isNull(idxSize)) ? c.getLong(idxSize) : 0L;
                    long dateMod = (idxDate >= 0 && !c.isNull(idxDate)) ? c.getLong(idxDate) : 0L;
                    int width = (idxW >= 0 && !c.isNull(idxW)) ? c.getInt(idxW) : 0;
                    int height = (idxH >= 0 && !c.isNull(idxH)) ? c.getInt(idxH) : 0;
                    long durMs = (idxDur >= 0 && !c.isNull(idxDur)) ? c.getLong(idxDur) : 0L;

                    JSONObject obj = new JSONObject();
                    obj.put("id", (isVideo ? "v_" : "i_") + id);
                    obj.put("numericId", id);
                    obj.put("uri", itemUri.toString());
                    obj.put("kind", isVideo ? "video" : "photo");
                    obj.put("name", name);
                    obj.put("mimeType", mime);
                    obj.put("size", size);
                    obj.put("dateModified", dateMod);
                    obj.put("width", width);
                    obj.put("height", height);
                    obj.put("album", bucket != null ? bucket : "");
                    obj.put("duration", durMs > 0 ? Math.max(1, Math.round(durMs / 1000.0f)) : 0);
                    out.add(obj);
                    count++;
                }
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void loadAudioFiles(final String requestId, final int offset, final int limit, final String query) {
            attachExecutor.execute(() -> {
                JSONObject payload = new JSONObject();
                try {
                    payload.put("requestId", requestId != null ? requestId : "");
                    if (!hasAudioAccess()) {
                        payload.put("error", "permission_denied");
                        payload.put("items", new JSONArray());
                        payload.put("total", 0);
                        payload.put("hasMore", false);
                        emitJsonEvent("luna-attach-audio-result", payload);
                        return;
                    }

                    ContentResolver cr = getContentResolver();
                    String[] proj = new String[] {
                        MediaStore.Audio.Media._ID,
                        MediaStore.Audio.Media.DISPLAY_NAME,
                        MediaStore.Audio.Media.TITLE,
                        MediaStore.Audio.Media.ARTIST,
                        MediaStore.Audio.Media.ALBUM,
                        MediaStore.Audio.Media.MIME_TYPE,
                        MediaStore.Audio.Media.SIZE,
                        MediaStore.Audio.Media.DURATION,
                        MediaStore.Audio.Media.DATE_MODIFIED,
                    };

                    String q = query != null ? query.trim().toLowerCase() : "";
                    List<JSONObject> matched = new ArrayList<>();
                    try (Cursor c = cr.query(
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                        proj,
                        null,
                        null,
                        MediaStore.Audio.Media.DATE_MODIFIED + " DESC"
                    )) {
                        if (c != null) {
                            int idxId = c.getColumnIndex(MediaStore.Audio.Media._ID);
                            int idxName = c.getColumnIndex(MediaStore.Audio.Media.DISPLAY_NAME);
                            int idxTitle = c.getColumnIndex(MediaStore.Audio.Media.TITLE);
                            int idxArtist = c.getColumnIndex(MediaStore.Audio.Media.ARTIST);
                            int idxAlbum = c.getColumnIndex(MediaStore.Audio.Media.ALBUM);
                            int idxMime = c.getColumnIndex(MediaStore.Audio.Media.MIME_TYPE);
                            int idxSize = c.getColumnIndex(MediaStore.Audio.Media.SIZE);
                            int idxDur = c.getColumnIndex(MediaStore.Audio.Media.DURATION);
                            int idxDate = c.getColumnIndex(MediaStore.Audio.Media.DATE_MODIFIED);

                            int scanned = 0;
                            while (c.moveToNext() && scanned < 1000) {
                                scanned++;
                                long id = idxId >= 0 ? c.getLong(idxId) : -1L;
                                if (id < 0) continue;
                                String name = (idxName >= 0 && !c.isNull(idxName)) ? c.getString(idxName) : "audio.mp3";
                                String title = (idxTitle >= 0 && !c.isNull(idxTitle)) ? c.getString(idxTitle) : name;
                                String artist = (idxArtist >= 0 && !c.isNull(idxArtist)) ? c.getString(idxArtist) : "";
                                if ("<unknown>".equalsIgnoreCase(artist)) artist = "";
                                String album = (idxAlbum >= 0 && !c.isNull(idxAlbum)) ? c.getString(idxAlbum) : "";
                                if ("<unknown>".equalsIgnoreCase(album)) album = "";

                                if (!q.isEmpty()) {
                                    String hay = (name + " " + title + " " + artist + " " + album).toLowerCase();
                                    if (!hay.contains(q)) continue;
                                }

                                String mime = (idxMime >= 0 && !c.isNull(idxMime)) ? c.getString(idxMime) : guessMimeType(name);
                                long size = (idxSize >= 0 && !c.isNull(idxSize)) ? c.getLong(idxSize) : 0L;
                                long durMs = (idxDur >= 0 && !c.isNull(idxDur)) ? c.getLong(idxDur) : 0L;
                                long dateMod = (idxDate >= 0 && !c.isNull(idxDate)) ? c.getLong(idxDate) : 0L;

                                JSONObject obj = new JSONObject();
                                obj.put("id", "a_" + id);
                                obj.put("uri", ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id).toString());
                                obj.put("name", name);
                                obj.put("title", title);
                                obj.put("artist", artist);
                                obj.put("album", album);
                                obj.put("mimeType", mime);
                                obj.put("size", size);
                                obj.put("duration", durMs > 0 ? Math.max(1, Math.round(durMs / 1000.0f)) : 0);
                                obj.put("dateModified", dateMod);
                                matched.add(obj);
                            }
                        }
                    }

                    int safeOffset = Math.max(0, offset);
                    int safeLimit = Math.max(1, Math.min(100, limit));
                    int end = Math.min(matched.size(), safeOffset + safeLimit);
                    JSONArray page = new JSONArray();
                    for (int i = safeOffset; i < end; i++) page.put(matched.get(i));

                    payload.put("items", page);
                    payload.put("total", matched.size());
                    payload.put("hasMore", end < matched.size());
                } catch (Throwable t) {
                    try {
                        payload.put("error", t.getClass().getSimpleName());
                        payload.put("items", new JSONArray());
                        payload.put("total", 0);
                        payload.put("hasMore", false);
                    } catch (Throwable ignored) {}
                }
                emitJsonEvent("luna-attach-audio-result", payload);
            });
        }

        @JavascriptInterface
        public void listDirectory(final String requestId, final String target) {
            attachExecutor.execute(() -> {
                JSONObject payload = new JSONObject();
                try {
                    payload.put("requestId", requestId != null ? requestId : "");
                    File dir;
                    boolean isDownloadsRoot = false;
                    if ("internal".equals(target) || target == null || target.trim().isEmpty()) {
                        dir = Environment.getExternalStorageDirectory();
                    } else if ("downloads".equals(target)) {
                        dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                        isDownloadsRoot = true;
                    } else {
                        dir = new File(target);
                    }

                    if (dir == null || !isPathAllowed(dir)) {
                        payload.put("error", "forbidden");
                        payload.put("entries", new JSONArray());
                        emitJsonEvent("luna-attach-dir-result", payload);
                        return;
                    }

                    File canonDir = dir.getCanonicalFile();
                    String parentPath = null;
                    File parent = canonDir.getParentFile();
                    if (parent != null && isPathAllowed(parent)) {
                        parentPath = parent.getCanonicalPath();
                    }

                    List<JSONObject> dirs = new ArrayList<>();
                    List<JSONObject> files = new ArrayList<>();
                    Set<String> seenNames = new HashSet<>();

                    File[] children = canonDir.listFiles();
                    if (children != null) {
                        for (File f : children) {
                            String name = f.getName();
                            if (name.startsWith(".")) continue;
                            seenNames.add(name.toLowerCase());
                            JSONObject entry = new JSONObject();
                            entry.put("name", name);
                            entry.put("path", f.getCanonicalPath());
                            entry.put("uri", f.getCanonicalPath());
                            entry.put("isDir", f.isDirectory());
                            entry.put("size", f.isDirectory() ? 0L : f.length());
                            entry.put("dateModified", f.lastModified() / 1000L);
                            entry.put("mimeType", f.isDirectory() ? "" : guessMimeType(name));
                            if (f.isDirectory()) dirs.add(entry); else files.add(entry);
                        }
                    }

                    // On Android 10+, merge MediaStore.Downloads so downloaded APKs/ZIPs/PDFs are visible
                    if (isDownloadsRoot && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentResolver cr = getContentResolver();
                        String[] proj = new String[] {
                            MediaStore.Downloads._ID,
                            MediaStore.Downloads.DISPLAY_NAME,
                            MediaStore.Downloads.MIME_TYPE,
                            MediaStore.Downloads.SIZE,
                            MediaStore.Downloads.DATE_MODIFIED,
                        };
                        try (Cursor c = cr.query(
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                            proj,
                            null,
                            null,
                            MediaStore.Downloads.DATE_MODIFIED + " DESC"
                        )) {
                            if (c != null) {
                                int idxId = c.getColumnIndex(MediaStore.Downloads._ID);
                                int idxName = c.getColumnIndex(MediaStore.Downloads.DISPLAY_NAME);
                                int idxMime = c.getColumnIndex(MediaStore.Downloads.MIME_TYPE);
                                int idxSize = c.getColumnIndex(MediaStore.Downloads.SIZE);
                                int idxDate = c.getColumnIndex(MediaStore.Downloads.DATE_MODIFIED);
                                int count = 0;
                                while (c.moveToNext() && count < 300) {
                                    long id = idxId >= 0 ? c.getLong(idxId) : -1L;
                                    if (id < 0) continue;
                                    String name = (idxName >= 0 && !c.isNull(idxName)) ? c.getString(idxName) : "file";
                                    if (seenNames.contains(name.toLowerCase())) continue;
                                    seenNames.add(name.toLowerCase());
                                    Uri dlUri = ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id);
                                    String mime = (idxMime >= 0 && !c.isNull(idxMime)) ? c.getString(idxMime) : guessMimeType(name);
                                    long size = (idxSize >= 0 && !c.isNull(idxSize)) ? c.getLong(idxSize) : 0L;
                                    long dateMod = (idxDate >= 0 && !c.isNull(idxDate)) ? c.getLong(idxDate) : 0L;
                                    JSONObject entry = new JSONObject();
                                    entry.put("name", name);
                                    entry.put("path", dlUri.toString());
                                    entry.put("uri", dlUri.toString());
                                    entry.put("isDir", false);
                                    entry.put("size", size);
                                    entry.put("dateModified", dateMod);
                                    entry.put("mimeType", mime);
                                    files.add(entry);
                                    count++;
                                }
                            }
                        } catch (Throwable ignored) {}
                    }

                    Collections.sort(dirs, (a, b) -> a.optString("name").compareToIgnoreCase(b.optString("name")));
                    Collections.sort(files, (a, b) -> Long.compare(b.optLong("dateModified"), a.optLong("dateModified")));

                    JSONArray entries = new JSONArray();
                    for (JSONObject d : dirs) entries.put(d);
                    for (JSONObject f : files) entries.put(f);

                    payload.put("path", canonDir.getPath());
                    payload.put("parentPath", parentPath != null ? parentPath : JSONObject.NULL);
                    payload.put("isDownloads", isDownloadsRoot);
                    payload.put("entries", entries);
                } catch (Throwable t) {
                    try {
                        payload.put("error", t.getClass().getSimpleName());
                        payload.put("entries", new JSONArray());
                    } catch (Throwable ignored) {}
                }
                emitJsonEvent("luna-attach-dir-result", payload);
            });
        }

        @JavascriptInterface
        public String openLocalFile(final String uriOrPath) {
            JSONObject res = new JSONObject();
            try {
                if (uriOrPath == null || uriOrPath.trim().isEmpty()) {
                    res.put("error", "empty_path");
                    return res.toString();
                }
                String target = uriOrPath.trim();
                String name = "file";
                String mimeType = "application/octet-stream";
                long size = 0L;
                InputStream in;

                if (target.startsWith("content://")) {
                    Uri uri = Uri.parse(target);
                    ContentResolver cr = getContentResolver();
                    try (Cursor c = cr.query(uri, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                        if (c != null && c.moveToFirst()) {
                            int nIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                            int sIdx = c.getColumnIndex(OpenableColumns.SIZE);
                            if (nIdx >= 0 && !c.isNull(nIdx)) name = c.getString(nIdx);
                            if (sIdx >= 0 && !c.isNull(sIdx)) size = c.getLong(sIdx);
                        }
                    } catch (Throwable ignored) {}
                    String resolvedMime = cr.getType(uri);
                    mimeType = (resolvedMime != null && !resolvedMime.isEmpty()) ? resolvedMime : guessMimeType(name);
                    in = cr.openInputStream(uri);
                } else {
                    File file = new File(target);
                    if (!isPathAllowed(file) || !file.exists() || !file.isFile()) {
                        res.put("error", "not_found");
                        return res.toString();
                    }
                    name = file.getName();
                    mimeType = guessMimeType(name);
                    size = file.length();
                    in = new FileInputStream(file);
                }

                if (in == null) {
                    res.put("error", "cannot_open");
                    return res.toString();
                }
                String sessionId = UUID.randomUUID().toString();
                openFileStreams.put(sessionId, new BufferedInputStream(in, 64 * 1024));
                res.put("sessionId", sessionId);
                res.put("name", name);
                res.put("mimeType", mimeType);
                res.put("size", size);
            } catch (Throwable t) {
                try { res.put("error", t.getClass().getSimpleName()); } catch (Throwable ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public String readLocalFileChunk(final String sessionId, final int maxBytes) {
            InputStream in = openFileStreams.get(sessionId);
            if (in == null) return "";
            int chunkSize = Math.max(4096, Math.min(512 * 1024, maxBytes));
            try {
                byte[] buf = new byte[chunkSize];
                int read = in.read(buf);
                if (read <= 0) return "";
                return Base64.encodeToString(buf, 0, read, Base64.NO_WRAP);
            } catch (Throwable ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public void closeLocalFile(final String sessionId) {
            InputStream in = openFileStreams.remove(sessionId);
            if (in != null) {
                try { in.close(); } catch (Throwable ignored) {}
            }
        }
    }

    private class LunaUpdaterBridge {
        private final AtomicBoolean downloadCancelled = new AtomicBoolean(false);
        private final AtomicBoolean downloadRunning = new AtomicBoolean(false);

        private boolean hasZipMagicHeader(File file) {
            if (file == null || !file.exists() || file.length() < 4) return false;
            try (FileInputStream fis = new FileInputStream(file)) {
                byte[] header = new byte[4];
                int read = fis.read(header);
                return read == 4
                    && header[0] == 0x50
                    && header[1] == 0x4B
                    && header[2] == 0x03
                    && header[3] == 0x04;
            } catch (Throwable ignored) {
                return false;
            }
        }

        private Signature[] getPackageSignatures(PackageInfo info) {
            if (info == null) return null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                SigningInfo si = info.signingInfo;
                if (si == null) return null;
                return si.hasMultipleSigners()
                    ? si.getApkContentsSigners()
                    : si.getSigningCertificateHistory();
            }
            return info.signatures;
        }

        private boolean signaturesMatch(Signature[] a, Signature[] b) {
            if (a == null || b == null || a.length == 0 || b.length == 0) {
                // If OEM hides signing info, let Android installer decide
                return true;
            }
            for (Signature sa : a) {
                for (Signature sb : b) {
                    if (sa != null && sb != null && sa.equals(sb)) {
                        return true;
                    }
                }
            }
            return false;
        }

        private long getVersionCodeFromInfo(PackageInfo info) {
            if (info == null) return 0L;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            return info.versionCode;
        }

        private String validateApkFile(File apkFile) {
            if (apkFile == null || !apkFile.exists() || apkFile.length() == 0) {
                return "file_not_found";
            }
            if (apkFile.length() < 100L * 1024L) {
                return "too_small";
            }
            if (!hasZipMagicHeader(apkFile)) {
                return "invalid_apk";
            }
            try {
                int sigFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? PackageManager.GET_SIGNING_CERTIFICATES
                    : PackageManager.GET_SIGNATURES;

                PackageInfo archiveInfo = getPackageManager().getPackageArchiveInfo(
                    apkFile.getAbsolutePath(),
                    sigFlags
                );
                if (archiveInfo == null) {
                    return "invalid_apk";
                }
                if (archiveInfo.packageName != null
                    && !archiveInfo.packageName.isEmpty()
                    && !archiveInfo.packageName.equals(getPackageName())) {
                    return "package_mismatch";
                }

                PackageInfo installedInfo = getPackageManager().getPackageInfo(
                    getPackageName(),
                    sigFlags
                );
                long archiveCode = getVersionCodeFromInfo(archiveInfo);
                long installedCode = getVersionCodeFromInfo(installedInfo);
                if (archiveCode > 0 && installedCode > 0 && archiveCode < installedCode) {
                    return "downgrade";
                }

                Signature[] archiveSigs = getPackageSignatures(archiveInfo);
                Signature[] installedSigs = getPackageSignatures(installedInfo);
                if (!signaturesMatch(archiveSigs, installedSigs)) {
                    return "signature_mismatch";
                }
            } catch (Throwable ignored) {
                return "invalid_apk";
            }
            return null;
        }

        private void launchValidatedInstaller(File apkFile) {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && !getPackageManager().canRequestPackageInstalls()) {
                        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-install-permission-needed'));");
                        return;
                    }

                    String validationError = validateApkFile(apkFile);
                    if (validationError != null) {
                        dispatchJsEvent(
                            "window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: false, error: '"
                                + sanitizeJsToken(validationError) + "' } }));"
                        );
                        return;
                    }

                    Uri apkUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        apkFile
                    );

                    Intent installIntent = new Intent(Intent.ACTION_VIEW);
                    installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    installIntent.setClipData(ClipData.newRawUri("Luna-Gram.apk", apkUri));
                    installIntent.putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true);
                    installIntent.addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION
                    );

                    if (installIntent.resolveActivity(getPackageManager()) == null) {
                        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: false, error: 'no_installer' } }));");
                        return;
                    }

                    startActivity(installIntent);
                    dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: true } }));");
                } catch (Throwable t) {
                    String safeMsg = sanitizeJsToken(t.getClass().getSimpleName());
                    dispatchJsEvent(
                        "window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: false, error: '"
                            + safeMsg + "' } }));"
                    );
                }
            });
        }

        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public String getAppVersionName() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return info.versionName != null ? info.versionName : "1.0.0";
            } catch (Throwable ignored) {
                return "1.0.0";
            }
        }

        @JavascriptInterface
        public long getAppVersionCode() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    return info.getLongVersionCode();
                }
                return info.versionCode;
            } catch (Throwable ignored) {
                return 1L;
            }
        }

        @JavascriptInterface
        public boolean canInstallPackages() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                return getPackageManager().canRequestPackageInstalls();
            }
            return true;
        }

        @JavascriptInterface
        public void openInstallPermissionSettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        Intent intent = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + getPackageName())
                        );
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    }
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public void cancelDownload() {
            downloadCancelled.set(true);
        }

        @JavascriptInterface
        public void downloadAndInstallApk(final String rawUrl, final long expectedSize) {
            if (rawUrl == null || !rawUrl.trim().toLowerCase().startsWith("https://")) {
                dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-download-error', { detail: { error: 'invalid_url' } }));");
                return;
            }
            if (!downloadRunning.compareAndSet(false, true)) {
                return;
            }
            downloadCancelled.set(false);
            final String startUrl = rawUrl.trim();

            new Thread(() -> {
                HttpURLConnection conn = null;
                File partFile = new File(getCacheDir(), "Luna-Gram.apk.part");
                File finalFile = new File(getCacheDir(), "Luna-Gram.apk");
                try {
                    if (partFile.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        partFile.delete();
                    }

                    String currentUrl = startUrl;
                    int responseCode = -1;
                    for (int hop = 0; hop < 10; hop++) {
                        if (downloadCancelled.get()) {
                            dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-download-error', { detail: { error: 'cancelled' } }));");
                            return;
                        }
                        URL url = new URL(currentUrl);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setRequestMethod("GET");
                        conn.setRequestProperty("User-Agent", "Luna-Gram-Updater");
                        conn.setRequestProperty("Accept", "application/octet-stream, application/vnd.android.package-archive, */*");
                        conn.connect();

                        responseCode = conn.getResponseCode();
                        if (responseCode == HttpURLConnection.HTTP_MOVED_PERM
                            || responseCode == HttpURLConnection.HTTP_MOVED_TEMP
                            || responseCode == HttpURLConnection.HTTP_SEE_OTHER
                            || responseCode == 307
                            || responseCode == 308) {
                            String location = conn.getHeaderField("Location");
                            conn.disconnect();
                            conn = null;
                            if (location == null || location.trim().isEmpty()) {
                                dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-download-error', { detail: { error: 'http_" + responseCode + "' } }));");
                                return;
                            }
                            currentUrl = new URL(url, location).toString();
                            continue;
                        }
                        break;
                    }

                    if (conn == null) {
                        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-download-error', { detail: { error: 'too_many_redirects' } }));");
                        return;
                    }
                    if (responseCode != HttpURLConnection.HTTP_OK) {
                        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-download-error', { detail: { error: 'http_" + responseCode + "' } }));");
                        return;
                    }

                    String contentType = conn.getContentType();
                    if (contentType != null && contentType.toLowerCase().contains("text/html")) {
                        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-download-error', { detail: { error: 'invalid_apk' } }));");
                        return;
                    }

                    long contentLength = conn.getContentLengthLong();
                    long totalBytes = contentLength > 0 ? contentLength : Math.max(0L, expectedSize);
                    long loaded = 0L;
                    long startedAt = System.currentTimeMillis();
                    long lastEmit = 0L;

                    try (InputStream in = new BufferedInputStream(conn.getInputStream());
                         FileOutputStream out = new FileOutputStream(partFile)) {
                        byte[] buf = new byte[32 * 1024];
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            if (downloadCancelled.get()) {
                                //noinspection ResultOfMethodCallIgnored
                                partFile.delete();
                                dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-download-error', { detail: { error: 'cancelled' } }));");
                                return;
                            }
                            out.write(buf, 0, n);
                            loaded += n;
                            long now = System.currentTimeMillis();
                            if (now - lastEmit >= 100L || (totalBytes > 0 && loaded >= totalBytes)) {
                                lastEmit = now;
                                double elapsedSec = Math.max(0.1d, (now - startedAt) / 1000.0d);
                                int percent = totalBytes > 0
                                    ? (int) Math.min(100L, Math.round((loaded * 100.0d) / totalBytes))
                                    : 0;
                                long speed = Math.round(loaded / elapsedSec);
                                dispatchJsEvent(
                                    "window.dispatchEvent(new CustomEvent('luna-apk-download-progress', { detail: { percent: "
                                        + percent + ", loadedBytes: " + loaded
                                        + ", totalBytes: " + (totalBytes > 0 ? totalBytes : loaded)
                                        + ", speedBytesPerSec: " + speed + " } }));"
                                );
                            }
                        }
                        out.flush();
                    }

                    String validationError = validateApkFile(partFile);
                    if (validationError != null) {
                        //noinspection ResultOfMethodCallIgnored
                        partFile.delete();
                        dispatchJsEvent(
                            "window.dispatchEvent(new CustomEvent('luna-apk-download-error', { detail: { error: '"
                                + sanitizeJsToken(validationError) + "' } }));"
                        );
                        return;
                    }

                    if (finalFile.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        finalFile.delete();
                    }
                    if (!partFile.renameTo(finalFile)) {
                        try (FileInputStream fis = new FileInputStream(partFile);
                             FileOutputStream fos = new FileOutputStream(finalFile)) {
                            byte[] cp = new byte[32 * 1024];
                            int r;
                            while ((r = fis.read(cp)) != -1) {
                                fos.write(cp, 0, r);
                            }
                            fos.flush();
                        }
                        //noinspection ResultOfMethodCallIgnored
                        partFile.delete();
                    }

                    double totalElapsed = Math.max(0.1d, (System.currentTimeMillis() - startedAt) / 1000.0d);
                    long finalLen = finalFile.length();
                    dispatchJsEvent(
                        "window.dispatchEvent(new CustomEvent('luna-apk-download-progress', { detail: { percent: 100, loadedBytes: "
                            + finalLen + ", totalBytes: " + (totalBytes > 0 ? totalBytes : finalLen)
                            + ", speedBytesPerSec: " + Math.round(finalLen / totalElapsed) + " } }));"
                    );
                    dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-download-done', { detail: { cached: true } }));");

                    launchValidatedInstaller(finalFile);
                } catch (Throwable t) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    if (downloadCancelled.get()) {
                        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-download-error', { detail: { error: 'cancelled' } }));");
                    } else {
                        String errCode = t instanceof java.io.IOException
                            ? "network_error"
                            : sanitizeJsToken(t.getClass().getSimpleName());
                        dispatchJsEvent(
                            "window.dispatchEvent(new CustomEvent('luna-apk-download-error', { detail: { error: '"
                                + errCode + "' } }));"
                        );
                    }
                } finally {
                    if (conn != null) {
                        try {
                            conn.disconnect();
                        } catch (Throwable ignored) {}
                    }
                    downloadRunning.set(false);
                }
            }).start();
        }

        @JavascriptInterface
        public String consumePendingUpdateTrigger() {
            String value = pendingUpdateTrigger;
            pendingUpdateTrigger = null;
            return value != null ? value : "";
        }

        public void stageAndInstallExternalApk(final Uri sourceUri) {
            if (sourceUri == null) return;
            if (!downloadRunning.compareAndSet(false, true)) {
                return;
            }
            pendingUpdateTrigger = "{\"type\":\"external-apk\",\"state\":\"preparing\"}";
            dispatchJsEvent(
                "window.dispatchEvent(new CustomEvent('luna-external-apk-update', { detail: { state: 'preparing' } }));"
            );

            new Thread(() -> {
                File partFile = new File(getCacheDir(), "Luna-Gram.apk.part");
                File finalFile = new File(getCacheDir(), "Luna-Gram.apk");
                final long MAX_APK_BYTES = 500L * 1024L * 1024L;
                try {
                    if (partFile.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        partFile.delete();
                    }
                    try (InputStream in = getContentResolver().openInputStream(sourceUri);
                         FileOutputStream out = new FileOutputStream(partFile)) {
                        if (in == null) {
                            throw new java.io.IOException("file_not_found");
                        }
                        byte[] buf = new byte[32 * 1024];
                        long total = 0L;
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            total += n;
                            if (total > MAX_APK_BYTES) {
                                throw new java.io.IOException("too_large");
                            }
                            out.write(buf, 0, n);
                        }
                        out.flush();
                    }

                    String validationError = validateApkFile(partFile);
                    if (validationError != null) {
                        //noinspection ResultOfMethodCallIgnored
                        partFile.delete();
                        String safeErr = sanitizeJsToken(validationError);
                        pendingUpdateTrigger = "{\"type\":\"external-apk\",\"state\":\"error\",\"error\":\"" + safeErr + "\"}";
                        dispatchJsEvent(
                            "window.dispatchEvent(new CustomEvent('luna-external-apk-update', { detail: { state: 'error', error: '"
                                + safeErr + "' } }));"
                        );
                        return;
                    }

                    String nextVersionName = "";
                    long nextVersionCode = 0L;
                    try {
                        PackageInfo archiveInfo = getPackageManager().getPackageArchiveInfo(
                            partFile.getAbsolutePath(),
                            0
                        );
                        if (archiveInfo != null) {
                            nextVersionName = archiveInfo.versionName != null ? archiveInfo.versionName : "";
                            nextVersionCode = getVersionCodeFromInfo(archiveInfo);
                        }
                    } catch (Throwable ignored) {}

                    if (finalFile.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        finalFile.delete();
                    }
                    if (!partFile.renameTo(finalFile)) {
                        try (FileInputStream fis = new FileInputStream(partFile);
                             FileOutputStream fos = new FileOutputStream(finalFile)) {
                            byte[] cp = new byte[32 * 1024];
                            int r;
                            while ((r = fis.read(cp)) != -1) {
                                fos.write(cp, 0, r);
                            }
                            fos.flush();
                        }
                        //noinspection ResultOfMethodCallIgnored
                        partFile.delete();
                    }

                    String safeVer = nextVersionName.replaceAll("[^0-9a-zA-Z._-]", "");
                    pendingUpdateTrigger = "{\"type\":\"external-apk\",\"state\":\"ready\",\"versionName\":\""
                        + safeVer + "\",\"versionCode\":" + nextVersionCode + "}";
                    dispatchJsEvent(
                        "window.dispatchEvent(new CustomEvent('luna-external-apk-update', { detail: { state: 'ready', versionName: '"
                            + safeVer + "', versionCode: " + nextVersionCode + " } }));"
                    );
                    launchValidatedInstaller(finalFile);
                } catch (Throwable t) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    String errCode = "invalid_apk";
                    if (t.getMessage() != null && ("file_not_found".equals(t.getMessage()) || "too_large".equals(t.getMessage()))) {
                        errCode = t.getMessage();
                    }
                    pendingUpdateTrigger = "{\"type\":\"external-apk\",\"state\":\"error\",\"error\":\"" + errCode + "\"}";
                    dispatchJsEvent(
                        "window.dispatchEvent(new CustomEvent('luna-external-apk-update', { detail: { state: 'error', error: '"
                            + errCode + "' } }));"
                    );
                } finally {
                    downloadRunning.set(false);
                }
            }).start();
        }

        private String validateExternalApkFile(File apkFile) {
            if (apkFile == null || !apkFile.exists() || apkFile.length() == 0) {
                return "file_not_found";
            }
            if (apkFile.length() < 10L * 1024L) {
                return "too_small";
            }
            if (!hasZipMagicHeader(apkFile)) {
                return "invalid_apk";
            }
            try {
                PackageInfo archiveInfo = getPackageManager().getPackageArchiveInfo(
                    apkFile.getAbsolutePath(),
                    0
                );
                if (archiveInfo == null) {
                    return "invalid_apk";
                }
            } catch (Throwable ignored) {
                return "invalid_apk";
            }
            return null;
        }

        private void launchExternalApkInstaller(File apkFile) {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && !getPackageManager().canRequestPackageInstalls()) {
                        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-install-permission-needed'));");
                        return;
                    }

                    String validationError = validateExternalApkFile(apkFile);
                    if (validationError != null) {
                        dispatchJsEvent(
                            "window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: false, error: '"
                                + sanitizeJsToken(validationError) + "' } }));"
                        );
                        return;
                    }

                    Uri apkUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        apkFile
                    );

                    String clipLabel = apkFile.getName();
                    if (clipLabel == null || clipLabel.trim().isEmpty()) {
                        clipLabel = "package.apk";
                    }

                    Intent installIntent = new Intent(Intent.ACTION_VIEW);
                    installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    installIntent.setClipData(ClipData.newRawUri(clipLabel, apkUri));
                    installIntent.putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true);
                    installIntent.addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION
                    );

                    if (installIntent.resolveActivity(getPackageManager()) == null) {
                        dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: false, error: 'no_installer' } }));");
                        return;
                    }

                    startActivity(installIntent);
                    dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: true } }));");
                } catch (Throwable t) {
                    String safeMsg = sanitizeJsToken(t.getClass().getSimpleName());
                    dispatchJsEvent(
                        "window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: false, error: '"
                            + safeMsg + "' } }));"
                    );
                }
            });
        }

        @JavascriptInterface
        public void installApk(final String rawPath) {
            File apkFile = new File(getCacheDir(), "Luna-Gram.apk");
            if (!apkFile.exists() || apkFile.length() == 0) {
                if (rawPath != null && !rawPath.trim().isEmpty()) {
                    String path = rawPath.trim();
                    if (path.startsWith("file://")) {
                        Uri parsed = Uri.parse(path);
                        if (parsed.getPath() != null) {
                            path = parsed.getPath();
                        }
                    }
                    apkFile = new File(path);
                }
            }
            launchValidatedInstaller(apkFile);
        }

        @JavascriptInterface
        public void installExternalApk(final String rawPath) {
            if (rawPath == null || rawPath.trim().isEmpty()) {
                dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: false, error: 'empty_path' } }));");
                return;
            }
            try {
                String path = rawPath.trim();
                if (path.startsWith("file://")) {
                    Uri parsed = Uri.parse(path);
                    if (parsed.getPath() != null) {
                        path = parsed.getPath();
                    }
                }
                File apkFile = new File(path);
                String cacheRoot = getCacheDir().getCanonicalPath() + File.separator;
                String targetCanonical = apkFile.getCanonicalPath();
                if (!targetCanonical.startsWith(cacheRoot)) {
                    dispatchJsEvent("window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: false, error: 'file_not_found' } }));");
                    return;
                }
                launchExternalApkInstaller(apkFile);
            } catch (Throwable t) {
                String safeMsg = sanitizeJsToken(t.getClass().getSimpleName());
                dispatchJsEvent(
                    "window.dispatchEvent(new CustomEvent('luna-apk-install-result', { detail: { started: false, error: '"
                        + safeMsg + "' } }));"
                );
            }
        }
    }

    private class LunaMediaBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public void updateState(
            final String title,
            final String artist,
            final String album,
            final boolean playing,
            final long positionMs,
            final long durationMs,
            final float playbackRate,
            final boolean canPrev,
            final boolean canNext,
            final String artworkDataUrl,
            final String artworkKey
        ) {
            runOnUiThread(() -> {
                try {
                    Intent svcIntent = new Intent(MainActivity.this, LunaMediaService.class);
                    svcIntent.setAction(LunaMediaService.ACTION_UPDATE);
                    svcIntent.putExtra(LunaMediaService.EXTRA_TITLE, title != null ? title : "");
                    svcIntent.putExtra(LunaMediaService.EXTRA_ARTIST, artist != null ? artist : "");
                    svcIntent.putExtra(LunaMediaService.EXTRA_ALBUM, album != null ? album : "");
                    svcIntent.putExtra(LunaMediaService.EXTRA_PLAYING, playing);
                    svcIntent.putExtra(LunaMediaService.EXTRA_POSITION_MS, Math.max(0L, positionMs));
                    svcIntent.putExtra(LunaMediaService.EXTRA_DURATION_MS, Math.max(0L, durationMs));
                    svcIntent.putExtra(LunaMediaService.EXTRA_PLAYBACK_RATE, playbackRate > 0f ? playbackRate : 1.0f);
                    svcIntent.putExtra(LunaMediaService.EXTRA_CAN_PREV, canPrev);
                    svcIntent.putExtra(LunaMediaService.EXTRA_CAN_NEXT, canNext);
                    svcIntent.putExtra(LunaMediaService.EXTRA_ARTWORK_DATA, artworkDataUrl != null ? artworkDataUrl : "");
                    svcIntent.putExtra(LunaMediaService.EXTRA_ARTWORK_KEY, artworkKey != null ? artworkKey : "");
                    if (!LunaMediaService.isRunning() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        ContextCompat.startForegroundService(MainActivity.this, svcIntent);
                    } else {
                        startService(svcIntent);
                    }
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public String getAudioOutputState() {
            return buildAudioOutputStateJson();
        }

        @JavascriptInterface
        public void clear() {
            runOnUiThread(() -> stopMediaServiceIfRunning());
        }
    }

    private void registerAudioOutputMonitor() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        if (lunaAudioDeviceCallback != null) return;
        try {
            lunaAudioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (lunaAudioManager == null) return;
            lunaAudioDeviceCallback = new AudioDeviceCallback() {
                @Override
                public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                    emitAudioOutputState();
                }

                @Override
                public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                    emitAudioOutputState();
                }
            };
            lunaAudioManager.registerAudioDeviceCallback(
                lunaAudioDeviceCallback,
                new Handler(Looper.getMainLooper())
            );
        } catch (Throwable ignored) {}
    }

    private void unregisterAudioOutputMonitor() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        if (lunaAudioManager != null && lunaAudioDeviceCallback != null) {
            try {
                lunaAudioManager.unregisterAudioDeviceCallback(lunaAudioDeviceCallback);
            } catch (Throwable ignored) {}
        }
        lunaAudioDeviceCallback = null;
    }

    private void emitAudioOutputState() {
        String json = buildAudioOutputStateJson();
        dispatchJsEvent(
            "window.dispatchEvent(new CustomEvent('luna-audio-output', { detail: " + json + " }));"
        );
    }

    private String buildAudioOutputStateJson() {
        JSONObject obj = new JSONObject();
        boolean btConnected = false;
        boolean wiredConnected = false;
        String btLabel = "";
        String wiredLabel = "";
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                AudioManager am = lunaAudioManager != null
                    ? lunaAudioManager
                    : (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    AudioDeviceInfo[] devices = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
                    for (AudioDeviceInfo dev : devices) {
                        int type = dev.getType();
                        boolean isBt = type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                            || type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO;
                        if (!isBt && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                            isBt = type == AudioDeviceInfo.TYPE_BLE_HEADSET
                                || type == AudioDeviceInfo.TYPE_BLE_SPEAKER;
                        }
                        if (!isBt && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            isBt = type == AudioDeviceInfo.TYPE_BLE_BROADCAST;
                        }
                        if (isBt) {
                            btConnected = true;
                            if (btLabel.isEmpty() && dev.getProductName() != null) {
                                btLabel = dev.getProductName().toString().trim();
                            }
                            continue;
                        }
                        boolean isWired = type == AudioDeviceInfo.TYPE_WIRED_HEADSET
                            || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES;
                        if (!isWired && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            isWired = type == AudioDeviceInfo.TYPE_USB_HEADSET;
                        }
                        if (isWired) {
                            wiredConnected = true;
                            if (wiredLabel.isEmpty() && dev.getProductName() != null) {
                                wiredLabel = dev.getProductName().toString().trim();
                            }
                        }
                    }
                }
            }
            obj.put("bluetoothConnected", btConnected);
            obj.put("externalConnected", btConnected || wiredConnected);
            obj.put("deviceLabel", btConnected ? btLabel : wiredLabel);
            obj.put("connectionType", btConnected ? "bluetooth" : (wiredConnected ? "wired" : "none"));
        } catch (Throwable ignored) {}
        return obj.toString();
    }
}
