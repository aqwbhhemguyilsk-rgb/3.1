package __PACKAGE__;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import androidx.annotation.Nullable;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Foreground-сервис воспроизведения музыки для Android 8–16+ (включая One UI на Samsung Tab).
 * Создаёт системный MediaSession и уведомление Notification.MediaStyle с:
 * - названием трека, исполнителем (если есть) и обложкой;
 * - шкалой перемотки (onSeekTo);
 * - кнопками «Предыдущий», «Пауза / Воспроизвести», «Следующий».
 * Использует только стандартные классы Android SDK без дополнительных Gradle-зависимостей.
 */
public class LunaMediaService extends Service {
    public static final String ACTION_UPDATE = "__PACKAGE__.action.MEDIA_UPDATE";
    public static final String ACTION_PLAY = "__PACKAGE__.action.MEDIA_PLAY";
    public static final String ACTION_PAUSE = "__PACKAGE__.action.MEDIA_PAUSE";
    public static final String ACTION_TOGGLE = "__PACKAGE__.action.MEDIA_TOGGLE";
    public static final String ACTION_PREV = "__PACKAGE__.action.MEDIA_PREV";
    public static final String ACTION_NEXT = "__PACKAGE__.action.MEDIA_NEXT";
    public static final String ACTION_STOP = "__PACKAGE__.action.MEDIA_STOP";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ALBUM = "album";
    public static final String EXTRA_PLAYING = "playing";
    public static final String EXTRA_POSITION_MS = "position_ms";
    public static final String EXTRA_DURATION_MS = "duration_ms";
    public static final String EXTRA_PLAYBACK_RATE = "playback_rate";
    public static final String EXTRA_CAN_PREV = "can_prev";
    public static final String EXTRA_CAN_NEXT = "can_next";
    public static final String EXTRA_ARTWORK_DATA = "artwork_data";
    public static final String EXTRA_ARTWORK_KEY = "artwork_key";

    private static final String CHANNEL_ID = "luna_media_playback";
    private static final int NOTIFICATION_ID = 4105;
    private static final int MAX_ARTWORK_PX = 384;

    public interface ActionListener {
        void onMediaAction(String action, long positionMs);
    }

    private static volatile ActionListener actionListener;
    private static volatile boolean running = false;

    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private MediaSession mediaSession;

    private String currentTitle = "Аудиозапись";
    private String currentArtist = "";
    private String currentAlbum = "";
    private boolean currentPlaying = false;
    private long currentPositionMs = 0L;
    private long currentDurationMs = 0L;
    private float currentPlaybackRate = 1.0f;
    private boolean currentCanPrev = true;
    private boolean currentCanNext = false;

    private String currentArtworkKey = "";
    private String loadingArtworkKey = "";
    @Nullable
    private Bitmap currentArtworkBitmap = null;
    private boolean noisyReceiverRegistered = false;

    private final BroadcastReceiver becomingNoisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                if (currentPlaying) {
                    currentPlaying = false;
                    updateSessionAndNotification(false);
                    emitAction("audio_noisy", currentPositionMs);
                }
            }
        }
    };

    public static void setActionListener(@Nullable ActionListener listener) {
        actionListener = listener;
    }

    public static boolean isRunning() {
        return running;
    }

    private static void emitAction(String action, long positionMs) {
        ActionListener listener = actionListener;
        if (listener != null) {
            listener.onMediaAction(action, positionMs);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        initMediaSession();
        registerNoisyReceiver();
    }

    private void registerNoisyReceiver() {
        if (noisyReceiverRegistered) return;
        try {
            IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(becomingNoisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(becomingNoisyReceiver, filter);
            }
            noisyReceiverRegistered = true;
        } catch (Throwable ignored) {}
    }

    private void unregisterNoisyReceiver() {
        if (!noisyReceiverRegistered) return;
        try {
            unregisterReceiver(becomingNoisyReceiver);
        } catch (Throwable ignored) {}
        noisyReceiverRegistered = false;
    }

    private void initMediaSession() {
        mediaSession = new MediaSession(this, "LunaMediaSession");
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS
                | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                currentPlaying = true;
                updateSessionAndNotification(false);
                emitAction("play", currentPositionMs);
            }

            @Override
            public void onPause() {
                currentPlaying = false;
                updateSessionAndNotification(false);
                emitAction("pause", currentPositionMs);
            }

            @Override
            public void onSkipToPrevious() {
                emitAction("prev", currentPositionMs);
            }

            @Override
            public void onSkipToNext() {
                emitAction("next", currentPositionMs);
            }

            @Override
            public void onSeekTo(long pos) {
                long clamped = Math.max(0L, currentDurationMs > 0L ? Math.min(currentDurationMs, pos) : pos);
                currentPositionMs = clamped;
                updateSessionAndNotification(false);
                emitAction("seek", clamped);
            }

            @Override
            public void onStop() {
                emitAction("stop", currentPositionMs);
                stopServiceCleanly();
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopServiceCleanly();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            emitAction("stop", currentPositionMs);
            stopServiceCleanly();
            return START_NOT_STICKY;
        }
        if (ACTION_PLAY.equals(action)) {
            currentPlaying = true;
            updateSessionAndNotification(false);
            emitAction("play", currentPositionMs);
            return START_NOT_STICKY;
        }
        if (ACTION_PAUSE.equals(action)) {
            currentPlaying = false;
            updateSessionAndNotification(false);
            emitAction("pause", currentPositionMs);
            return START_NOT_STICKY;
        }
        if (ACTION_TOGGLE.equals(action)) {
            currentPlaying = !currentPlaying;
            updateSessionAndNotification(false);
            emitAction("toggle", currentPositionMs);
            return START_NOT_STICKY;
        }
        if (ACTION_PREV.equals(action)) {
            emitAction("prev", currentPositionMs);
            return START_NOT_STICKY;
        }
        if (ACTION_NEXT.equals(action)) {
            emitAction("next", currentPositionMs);
            return START_NOT_STICKY;
        }

        String title = intent.getStringExtra(EXTRA_TITLE);
        currentTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Аудиозапись";
        String artist = intent.getStringExtra(EXTRA_ARTIST);
        currentArtist = artist != null ? artist.trim() : "";
        String album = intent.getStringExtra(EXTRA_ALBUM);
        currentAlbum = album != null ? album.trim() : "";
        currentPlaying = intent.getBooleanExtra(EXTRA_PLAYING, false);
        currentPositionMs = Math.max(0L, intent.getLongExtra(EXTRA_POSITION_MS, 0L));
        currentDurationMs = Math.max(0L, intent.getLongExtra(EXTRA_DURATION_MS, 0L));
        float rate = intent.getFloatExtra(EXTRA_PLAYBACK_RATE, 1.0f);
        currentPlaybackRate = rate > 0f ? rate : 1.0f;
        currentCanPrev = intent.getBooleanExtra(EXTRA_CAN_PREV, true);
        currentCanNext = intent.getBooleanExtra(EXTRA_CAN_NEXT, false);

        String artworkKey = intent.getStringExtra(EXTRA_ARTWORK_KEY);
        String artworkData = intent.getStringExtra(EXTRA_ARTWORK_DATA);
        handleArtworkUpdate(artworkKey != null ? artworkKey : "", artworkData != null ? artworkData : "");

        updateSessionAndNotification(!running);
        return START_NOT_STICKY;
    }

    private void handleArtworkUpdate(String artworkKey, String artworkData) {
        if (artworkKey.isEmpty()) {
            currentArtworkKey = "";
            loadingArtworkKey = "";
            currentArtworkBitmap = null;
            return;
        }
        if (artworkKey.equals(currentArtworkKey) && currentArtworkBitmap != null) {
            return;
        }
        if (!artworkKey.equals(currentArtworkKey) && artworkData.isEmpty()) {
            // Track changed before resized artwork arrived; clear previous cover so it doesn't linger
            currentArtworkKey = artworkKey;
            loadingArtworkKey = "";
            currentArtworkBitmap = null;
            return;
        }
        if (artworkKey.equals(loadingArtworkKey)) {
            return;
        }
        if (!artworkData.isEmpty()) {
            final String targetKey = artworkKey;
            loadingArtworkKey = targetKey;
            artworkExecutor.execute(() -> {
                final Bitmap decoded = decodeArtworkBitmap(artworkData);
                mainHandler.post(() -> {
                    if (!running || !targetKey.equals(loadingArtworkKey)) {
                        return;
                    }
                    currentArtworkKey = targetKey;
                    currentArtworkBitmap = decoded;
                    updateSessionAndNotification(false);
                });
            });
        }
    }

    @Nullable
    private Bitmap decodeArtworkBitmap(String source) {
        try {
            Bitmap raw = null;
            if (source.startsWith("data:image/")) {
                int commaIdx = source.indexOf(',');
                if (commaIdx > 0 && commaIdx < source.length() - 1) {
                    String b64 = source.substring(commaIdx + 1);
                    byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                    raw = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                }
            } else if (source.startsWith("http://") || source.startsWith("https://")) {
                HttpURLConnection conn = null;
                try {
                    URL url = new URL(source);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setConnectTimeout(4500);
                    conn.setReadTimeout(4500);
                    conn.setInstanceFollowRedirects(true);
                    if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                        try (InputStream is = conn.getInputStream()) {
                            raw = BitmapFactory.decodeStream(is);
                        }
                    }
                } finally {
                    if (conn != null) {
                        try {
                            conn.disconnect();
                        } catch (Throwable ignored) {}
                    }
                }
            }
            if (raw == null) return null;
            int w = raw.getWidth();
            int h = raw.getHeight();
            int maxSide = Math.max(w, h);
            if (maxSide > MAX_ARTWORK_PX) {
                float scale = (float) MAX_ARTWORK_PX / maxSide;
                int tw = Math.max(1, Math.round(w * scale));
                int th = Math.max(1, Math.round(h * scale));
                Bitmap scaled = Bitmap.createScaledBitmap(raw, tw, th, true);
                if (scaled != raw) {
                    raw.recycle();
                }
                return scaled;
            }
            return raw;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void updateSessionAndNotification(boolean forceStartForeground) {
        if (mediaSession == null) return;

        long actions =
            PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SEEK_TO
                | PlaybackState.ACTION_STOP;
        if (currentCanPrev) {
            actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
        }
        if (currentCanNext) {
            actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
        }

        int pbState = currentPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        float speed = currentPlaying ? currentPlaybackRate : 0f;
        PlaybackState state = new PlaybackState.Builder()
            .setActions(actions)
            .setState(pbState, currentPositionMs, speed, SystemClock.elapsedRealtime())
            .build();
        mediaSession.setPlaybackState(state);

        MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle);
        if (!currentArtist.isEmpty()) {
            metaBuilder.putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist);
        }
        if (!currentAlbum.isEmpty()) {
            metaBuilder.putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum);
        }
        if (currentDurationMs > 0L) {
            metaBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, currentDurationMs);
        }
        if (currentArtworkBitmap != null && !currentArtworkBitmap.isRecycled()) {
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, currentArtworkBitmap);
        }
        mediaSession.setMetadata(metaBuilder.build());

        Notification notification = buildNotification();
        if (forceStartForeground || !running) {
            if (startForegroundCompat(notification)) {
                running = true;
            } else {
                // Fallback to regular notification if foreground promotion was blocked
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (manager != null) {
                    try {
                        manager.notify(NOTIFICATION_ID, notification);
                        running = true;
                    } catch (Throwable ignored) {
                        stopServiceCleanly();
                    }
                }
            }
        } else {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                try {
                    manager.notify(NOTIFICATION_ID, notification);
                } catch (Throwable ignored) {}
            }
        }
    }

    private PendingIntent serviceActionIntent(String action, int requestCode) {
        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        Intent intent = new Intent(this, LunaMediaService.class);
        intent.setAction(action);
        return PendingIntent.getService(this, requestCode, intent, pendingFlags);
    }

    private Notification buildNotification() {
        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, pendingFlags);

        PendingIntent prevIntent = serviceActionIntent(ACTION_PREV, 11);
        PendingIntent playPauseIntent = serviceActionIntent(
            currentPlaying ? ACTION_PAUSE : ACTION_PLAY,
            12
        );
        PendingIntent nextIntent = serviceActionIntent(ACTION_NEXT, 13);
        PendingIntent deleteIntent = serviceActionIntent(ACTION_STOP, 14);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        builder
            .setSmallIcon(currentPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play)
            .setContentTitle(currentTitle)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setOngoing(currentPlaying)
            .setContentIntent(contentIntent)
            .setDeleteIntent(deleteIntent)
            .setCategory(Notification.CATEGORY_TRANSPORT);

        if (!currentArtist.isEmpty()) {
            builder.setContentText(currentArtist);
        }
        if (currentArtworkBitmap != null && !currentArtworkBitmap.isRecycled()) {
            builder.setLargeIcon(currentArtworkBitmap);
        }

        builder.addAction(
            new Notification.Action.Builder(
                android.R.drawable.ic_media_previous,
                "Предыдущий",
                prevIntent
            ).build()
        );
        builder.addAction(
            new Notification.Action.Builder(
                currentPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                currentPlaying ? "Пауза" : "Воспроизвести",
                playPauseIntent
            ).build()
        );
        builder.addAction(
            new Notification.Action.Builder(
                android.R.drawable.ic_media_next,
                "Следующий",
                nextIntent
            ).build()
        );

        Notification.MediaStyle mediaStyle = new Notification.MediaStyle()
            .setMediaSession(mediaSession.getSessionToken())
            .setShowActionsInCompactView(0, 1, 2);
        builder.setStyle(mediaStyle);

        return builder.build();
    }

    private boolean startForegroundCompat(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
                return true;
            } catch (Throwable ignored) {
                if (Build.VERSION.SDK_INT >= 34) {
                    return false;
                }
            }
        }
        try {
            startForeground(NOTIFICATION_ID, notification);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Музыкальный плеер",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Управление воспроизведением музыки Luna в шторке уведомлений");
            channel.setShowBadge(false);
            channel.setSound(null, null);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private void stopServiceCleanly() {
        running = false;
        loadingArtworkKey = "";
        currentArtworkKey = "";
        currentArtworkBitmap = null;
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
            } catch (Throwable ignored) {}
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Throwable ignored) {}
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) {
            try {
                manager.cancel(NOTIFICATION_ID);
            } catch (Throwable ignored) {}
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        loadingArtworkKey = "";
        currentArtworkBitmap = null;
        unregisterNoisyReceiver();
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Throwable ignored) {}
            mediaSession = null;
        }
        artworkExecutor.shutdownNow();
        mainHandler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
