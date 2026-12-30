package __PACKAGE__;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.Display;
import android.view.WindowManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/**
 * Foreground-сервис реального захвата экрана (MediaProjection + VirtualDisplay + ImageReader)
 * для Android 8–16+ внутри Capacitor WebView.
 * Передаёт сжатые JPEG-кадры через lock-free буфер в LunaScreenShareBridge.getLatestFrame(),
 * чтобы WebView формировал реальный MediaStream через canvas.captureStream() для WebRTC.
 */
public class ScreenCaptureService extends Service {
    public static final String ACTION_START = "__PACKAGE__.action.START_SCREEN_CAPTURE";
    public static final String ACTION_STOP = "__PACKAGE__.action.STOP_SCREEN_CAPTURE";
    public static final String EXTRA_RESULT_CODE = "result_code";
    public static final String EXTRA_RESULT_DATA = "result_data";

    private static final String CHANNEL_ID = "luna_screen_share";
    private static final int NOTIFICATION_ID = 4102;
    private static final int MAX_CAPTURE_DIMENSION = 720;
    private static final long MIN_FRAME_INTERVAL_MS = 100L; // ~10 fps
    private static final int JPEG_QUALITY = 55;

    public interface StartListener {
        void onScreenCaptureStarted(int width, int height);
        void onScreenCaptureFailed(String reason);
    }

    public interface StopListener {
        void onScreenCaptureStopped(String reason);
    }

    private static volatile StartListener startListener;
    private static volatile StopListener stopListener;
    private static volatile boolean running = false;

    // Lock-free slot for the latest encoded frame: "seq|width|height|base64"
    private static volatile int latestFrameSeq = 0;
    private static volatile String latestFramePayload = null;
    private static volatile int currentWidth = 0;
    private static volatile int currentHeight = 0;

    private MediaProjection mediaProjection;
    private MediaProjection.Callback projectionCallback;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread captureThread;
    private Handler captureHandler;

    private int captureWidth = 0;
    private int captureHeight = 0;
    private int captureDensityDpi = DisplayMetrics.DENSITY_DEFAULT;
    private long lastFrameTimeMs = 0L;
    private int localSeq = 0;

    private Bitmap reusableBitmap;
    private Canvas reusableCanvas;
    private Bitmap paddedBitmap;
    private final ByteArrayOutputStream jpegBuffer = new ByteArrayOutputStream(64 * 1024);

    public static void setStartListener(@Nullable StartListener listener) {
        startListener = listener;
    }

    public static void setStopListener(@Nullable StopListener listener) {
        stopListener = listener;
    }

    public static boolean isRunning() {
        return running;
    }

    public static int getCurrentWidth() {
        return currentWidth;
    }

    public static int getCurrentHeight() {
        return currentHeight;
    }

    /**
     * Returns "seq|width|height|base64" if a newer frame is available than lastSeq,
     * otherwise returns null with zero allocations.
     */
    @Nullable
    public static String getLatestFrame(int lastSeq) {
        int seq = latestFrameSeq;
        if (!running || seq == 0 || seq == lastSeq) {
            return null;
        }
        return latestFramePayload;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopAndRelease("null_intent");
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopAndRelease("user");
            return START_NOT_STICKY;
        }

        if (ACTION_START.equals(action)) {
            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0);
            Intent resultData = getParcelableExtraCompat(intent, EXTRA_RESULT_DATA);
            if (resultCode == 0 || resultData == null) {
                notifyStartFailed("invalid_result");
                stopAndRelease("invalid_result");
                return START_NOT_STICKY;
            }

            try {
                startForegroundCompat();
            } catch (Throwable t) {
                notifyStartFailed("foreground_denied");
                stopAndRelease("foreground_denied");
                return START_NOT_STICKY;
            }

            try {
                MediaProjectionManager mpm =
                    (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                if (mpm == null) {
                    notifyStartFailed("service_unavailable");
                    stopAndRelease("service_unavailable");
                    return START_NOT_STICKY;
                }

                releaseCapturePipeline();
                releaseProjectionOnly();

                mediaProjection = mpm.getMediaProjection(resultCode, resultData);
                if (mediaProjection == null) {
                    notifyStartFailed("projection_null");
                    stopAndRelease("projection_null");
                    return START_NOT_STICKY;
                }

                ensureCaptureThread();

                // Android 14+ requires registering MediaProjection.Callback BEFORE createVirtualDisplay()
                projectionCallback = new MediaProjection.Callback() {
                    @Override
                    public void onStop() {
                        stopAndRelease("system_stop");
                    }
                };
                mediaProjection.registerCallback(projectionCallback, captureHandler);

                computeCaptureMetrics();
                startVirtualDisplay();

                latestFrameSeq = 0;
                latestFramePayload = null;
                localSeq = 0;
                lastFrameTimeMs = 0L;
                currentWidth = captureWidth;
                currentHeight = captureHeight;
                running = true;

                StartListener listener = startListener;
                if (listener != null) {
                    listener.onScreenCaptureStarted(captureWidth, captureHeight);
                }
            } catch (Throwable t) {
                notifyStartFailed("exception");
                stopAndRelease("exception");
                return START_NOT_STICKY;
            }
        }

        return START_NOT_STICKY;
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (!running || virtualDisplay == null || captureHandler == null) {
            return;
        }
        captureHandler.post(() -> {
            if (!running || virtualDisplay == null) return;
            try {
                int oldW = captureWidth;
                int oldH = captureHeight;
                computeCaptureMetrics();
                if (captureWidth == oldW && captureHeight == oldH) {
                    return;
                }
                currentWidth = captureWidth;
                currentHeight = captureHeight;
                recreateImageReaderAndResize();
            } catch (Throwable ignored) {}
        });
    }

    private void notifyStartFailed(String reason) {
        StartListener listener = startListener;
        if (listener != null) {
            listener.onScreenCaptureFailed(reason);
        }
    }

    private void ensureCaptureThread() {
        if (captureThread == null || !captureThread.isAlive()) {
            captureThread = new HandlerThread("LunaScreenCapture");
            captureThread.start();
            captureHandler = new Handler(captureThread.getLooper());
        }
    }

    @SuppressWarnings("deprecation")
    private void computeCaptureMetrics() {
        DisplayMetrics dm = new DisplayMetrics();
        WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        if (wm != null) {
            Display display = wm.getDefaultDisplay();
            if (display != null) {
                display.getRealMetrics(dm);
            }
        }
        if (dm.widthPixels <= 0 || dm.heightPixels <= 0) {
            dm = getResources().getDisplayMetrics();
        }
        int rawW = Math.max(2, dm.widthPixels);
        int rawH = Math.max(2, dm.heightPixels);
        captureDensityDpi = Math.max(120, dm.densityDpi);

        int maxDim = Math.max(rawW, rawH);
        if (maxDim > MAX_CAPTURE_DIMENSION) {
            float scale = (float) MAX_CAPTURE_DIMENSION / (float) maxDim;
            rawW = Math.round(rawW * scale);
            rawH = Math.round(rawH * scale);
        }
        // Keep even dimensions for video encoders (H.264/VP8)
        captureWidth = Math.max(2, rawW & ~1);
        captureHeight = Math.max(2, rawH & ~1);
    }

    private void startVirtualDisplay() {
        imageReader = ImageReader.newInstance(
            captureWidth,
            captureHeight,
            PixelFormat.RGBA_8888,
            2
        );
        imageReader.setOnImageAvailableListener(this::handleImageAvailable, captureHandler);

        virtualDisplay = mediaProjection.createVirtualDisplay(
            "LunaScreenShare",
            captureWidth,
            captureHeight,
            captureDensityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader.getSurface(),
            null,
            captureHandler
        );
    }

    private void recreateImageReaderAndResize() {
        ImageReader oldReader = imageReader;
        ImageReader nextReader = ImageReader.newInstance(
            captureWidth,
            captureHeight,
            PixelFormat.RGBA_8888,
            2
        );
        nextReader.setOnImageAvailableListener(this::handleImageAvailable, captureHandler);
        imageReader = nextReader;

        if (virtualDisplay != null) {
            virtualDisplay.resize(captureWidth, captureHeight, captureDensityDpi);
            virtualDisplay.setSurface(nextReader.getSurface());
        }

        if (oldReader != null) {
            try {
                oldReader.setOnImageAvailableListener(null, null);
                oldReader.close();
            } catch (Throwable ignored) {}
        }
    }

    private void handleImageAvailable(ImageReader reader) {
        if (!running) return;
        Image image = null;
        try {
            image = reader.acquireLatestImage();
            if (image == null) return;

            long now = System.currentTimeMillis();
            if (now - lastFrameTimeMs < MIN_FRAME_INTERVAL_MS && localSeq > 0) {
                return;
            }

            Image.Plane[] planes = image.getPlanes();
            if (planes == null || planes.length == 0) return;
            Image.Plane plane = planes[0];
            ByteBuffer buffer = plane.getBuffer();
            if (buffer == null) return;

            int imgW = image.getWidth();
            int imgH = image.getHeight();
            int pixelStride = plane.getPixelStride();
            int rowStride = plane.getRowStride();
            if (imgW <= 0 || imgH <= 0 || pixelStride <= 0) return;

            int rowPadding = rowStride - pixelStride * imgW;
            Bitmap outBmp;

            if (rowPadding == 0) {
                if (reusableBitmap == null || reusableBitmap.getWidth() != imgW || reusableBitmap.getHeight() != imgH) {
                    if (reusableBitmap != null) reusableBitmap.recycle();
                    reusableBitmap = Bitmap.createBitmap(imgW, imgH, Bitmap.Config.ARGB_8888);
                    reusableCanvas = null;
                }
                buffer.rewind();
                reusableBitmap.copyPixelsFromBuffer(buffer);
                outBmp = reusableBitmap;
            } else {
                int paddedW = imgW + (rowPadding / pixelStride);
                if (paddedW < imgW) {
                    paddedW = imgW;
                }
                if (paddedBitmap == null || paddedBitmap.getWidth() != paddedW || paddedBitmap.getHeight() != imgH) {
                    if (paddedBitmap != null) paddedBitmap.recycle();
                    paddedBitmap = Bitmap.createBitmap(paddedW, imgH, Bitmap.Config.ARGB_8888);
                }
                buffer.rewind();
                paddedBitmap.copyPixelsFromBuffer(buffer);

                if (reusableBitmap == null || reusableBitmap.getWidth() != imgW || reusableBitmap.getHeight() != imgH) {
                    if (reusableBitmap != null) reusableBitmap.recycle();
                    reusableBitmap = Bitmap.createBitmap(imgW, imgH, Bitmap.Config.ARGB_8888);
                    reusableCanvas = new Canvas(reusableBitmap);
                } else if (reusableCanvas == null) {
                    reusableCanvas = new Canvas(reusableBitmap);
                }
                reusableCanvas.drawBitmap(paddedBitmap, 0f, 0f, null);
                outBmp = reusableBitmap;
            }

            jpegBuffer.reset();
            boolean compressed = outBmp.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, jpegBuffer);
            if (!compressed || jpegBuffer.size() == 0) return;

            String b64 = Base64.encodeToString(jpegBuffer.toByteArray(), Base64.NO_WRAP);
            int nextSeq = localSeq + 1;
            if (nextSeq <= 0) nextSeq = 1;
            localSeq = nextSeq;
            lastFrameTimeMs = now;

            latestFramePayload = nextSeq + "|" + imgW + "|" + imgH + "|" + b64;
            latestFrameSeq = nextSeq;
        } catch (Throwable ignored) {
            // Skip frame safely on vendor driver hiccups
        } finally {
            if (image != null) {
                try {
                    image.close();
                } catch (Throwable ignored) {}
            }
        }
    }

    private void startForegroundCompat() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT
        );

        Intent stopIntent = new Intent(this, ScreenCaptureService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPendingIntent = PendingIntent.getService(
            this,
            1,
            stopIntent,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT
        );

        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Luna")
            .setContentText("Вы транслируете экран")
            .setSmallIcon(android.R.drawable.presence_video_online)
            .setOngoing(true)
            .setContentIntent(contentIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Остановить", stopPendingIntent)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // Use MEDIA_PROJECTION specifically (subset of manifest foregroundServiceType)
            // to avoid SecurityException on Android 14/15 when phoneCall/microphone role isn't held.
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Трансляция экрана",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Активная демонстрация экрана во время звонка Luna");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private void releaseCapturePipeline() {
        if (virtualDisplay != null) {
            try {
                virtualDisplay.release();
            } catch (Throwable ignored) {}
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try {
                imageReader.setOnImageAvailableListener(null, null);
            } catch (Throwable ignored) {}
            try {
                imageReader.close();
            } catch (Throwable ignored) {}
            imageReader = null;
        }
        if (captureThread != null) {
            try {
                captureThread.quitSafely();
            } catch (Throwable ignored) {}
            captureThread = null;
        }
        captureHandler = null;
        reusableCanvas = null;
        if (reusableBitmap != null) {
            try {
                reusableBitmap.recycle();
            } catch (Throwable ignored) {}
            reusableBitmap = null;
        }
        if (paddedBitmap != null) {
            try {
                paddedBitmap.recycle();
            } catch (Throwable ignored) {}
            paddedBitmap = null;
        }
        latestFrameSeq = 0;
        latestFramePayload = null;
        currentWidth = 0;
        currentHeight = 0;
    }

    private void releaseProjectionOnly() {
        if (mediaProjection != null) {
            try {
                if (projectionCallback != null) {
                    mediaProjection.unregisterCallback(projectionCallback);
                }
            } catch (Throwable ignored) {}
            try {
                mediaProjection.stop();
            } catch (Throwable ignored) {}
            mediaProjection = null;
        }
        projectionCallback = null;
    }

    private void stopAndRelease(String reason) {
        boolean wasRunning = running || mediaProjection != null || virtualDisplay != null;
        running = false;
        releaseCapturePipeline();
        releaseProjectionOnly();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Throwable ignored) {}

        stopSelf();

        if (wasRunning) {
            StopListener listener = stopListener;
            if (listener != null) {
                listener.onScreenCaptureStopped(reason);
            }
        }
    }

    @Override
    public void onDestroy() {
        running = false;
        releaseCapturePipeline();
        releaseProjectionOnly();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @SuppressWarnings("deprecation")
    @Nullable
    private static Intent getParcelableExtraCompat(Intent intent, String key) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(key, Intent.class);
        }
        return intent.getParcelableExtra(key);
    }
}
