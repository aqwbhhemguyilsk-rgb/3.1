package __PACKAGE__;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Foreground-сервис активного голосового/видеозвонка для Android 8–16+.
 * Держит процесс живым при сворачивании/блокировке экрана и отображает
 * постоянное уведомление с кнопкой завершения звонка.
 */
public class LunaCallForegroundService extends Service {
    public static final String ACTION_START = "__PACKAGE__.action.START_ACTIVE_CALL";
    public static final String ACTION_UPDATE = "__PACKAGE__.action.UPDATE_ACTIVE_CALL";
    public static final String ACTION_HANGUP = "__PACKAGE__.action.HANGUP_ACTIVE_CALL";
    public static final String ACTION_STOP = "__PACKAGE__.action.STOP_ACTIVE_CALL";

    public static final String EXTRA_PEER_NAME = "peer_name";
    public static final String EXTRA_STATUS_TEXT = "status_text";
    public static final String EXTRA_IS_VIDEO = "is_video";
    public static final String EXTRA_CONNECTED_AT = "connected_at_ms";

    private static final String CHANNEL_ID = "luna_active_call";
    private static final int NOTIFICATION_ID = 4103;

    public interface ActionListener {
        void onHangupRequested();
    }

    private static volatile ActionListener actionListener;
    private static volatile boolean running = false;

    private String currentPeerName = "Звонок Luna";
    private String currentStatusText = "Соединение…";
    private boolean currentIsVideo = false;
    private long connectedAtMs = 0L;

    public static void setActionListener(@Nullable ActionListener listener) {
        actionListener = listener;
    }

    public static boolean isRunning() {
        return running;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopServiceCleanly();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_HANGUP.equals(action)) {
            ActionListener listener = actionListener;
            if (listener != null) {
                listener.onHangupRequested();
            }
            stopServiceCleanly();
            return START_NOT_STICKY;
        }

        if (ACTION_STOP.equals(action)) {
            stopServiceCleanly();
            return START_NOT_STICKY;
        }

        String peerName = intent.getStringExtra(EXTRA_PEER_NAME);
        if (peerName != null && !peerName.trim().isEmpty()) {
            currentPeerName = peerName.trim();
        }
        String statusText = intent.getStringExtra(EXTRA_STATUS_TEXT);
        if (statusText != null && !statusText.trim().isEmpty()) {
            currentStatusText = statusText.trim();
        }
        if (intent.hasExtra(EXTRA_IS_VIDEO)) {
            currentIsVideo = intent.getBooleanExtra(EXTRA_IS_VIDEO, false);
        }
        if (intent.hasExtra(EXTRA_CONNECTED_AT)) {
            connectedAtMs = intent.getLongExtra(EXTRA_CONNECTED_AT, 0L);
        }

        Notification notification = buildNotification();

        if (ACTION_START.equals(action) || !running) {
            if (startForegroundCompat(notification)) {
                running = true;
            } else {
                stopServiceCleanly();
                return START_NOT_STICKY;
            }
        } else if (ACTION_UPDATE.equals(action)) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                try {
                    manager.notify(NOTIFICATION_ID, notification);
                } catch (Throwable ignored) {}
            }
        }

        return START_NOT_STICKY;
    }

    private Notification buildNotification() {
        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, pendingFlags);

        Intent hangupIntent = new Intent(this, LunaCallForegroundService.class);
        hangupIntent.setAction(ACTION_HANGUP);
        PendingIntent hangupPendingIntent = PendingIntent.getService(this, 1, hangupIntent, pendingFlags);

        int iconRes = currentIsVideo
            ? android.R.drawable.presence_video_online
            : android.R.drawable.stat_sys_phone_call;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(currentPeerName)
            .setContentText(currentStatusText)
            .setSmallIcon(iconRes)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(contentIntent)
            .addAction(
                android.R.drawable.ic_menu_close_clear_cancel,
                "Завершить",
                hangupPendingIntent
            );

        if (connectedAtMs > 0L) {
            builder.setWhen(connectedAtMs);
            builder.setShowWhen(true);
            builder.setUsesChronometer(true);
        }

        return builder.build();
    }

    private boolean startForegroundCompat(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            boolean hasMic = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED;

            int primaryType = ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL;
            if (hasMic && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                primaryType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            }

            try {
                startForeground(NOTIFICATION_ID, notification, primaryType);
                return true;
            } catch (Throwable ignored) {
                if (hasMic && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    try {
                        startForeground(
                            NOTIFICATION_ID,
                            notification,
                            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                        );
                        return true;
                    } catch (Throwable ignoredMic) {}
                }
                try {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
                    );
                    return true;
                } catch (Throwable ignoredPhone) {}
            }
            if (Build.VERSION.SDK_INT >= 34) {
                // Calling untyped startForeground() on Android 14+ throws MissingForegroundServiceTypeException
                return false;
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
                "Активный звонок",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Уведомление активного звонка Luna");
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
        connectedAtMs = 0L;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Throwable ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
