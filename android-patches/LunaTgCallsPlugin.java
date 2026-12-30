package __PACKAGE__;

import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.PowerManager;
import android.util.Base64;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

/**
 * Capacitor 6 плагин `LunaTgCalls` — нативная Android-часть для звонков Telegram (tgcalls).
 * Реализует контракт `src/services/nativeTgCalls.ts`: управление AudioManager,
 * аудиофокусом, маршрутами звука (динамик/разговорный/гарнитура/Bluetooth),
 * датчиком приближения, WakeLock, foreground-сервисом и JNI-движком `LunaTgCallsEngine`.
 */
@CapacitorPlugin(name = "LunaTgCalls")
public class LunaTgCallsPlugin extends Plugin implements LunaTgCallsEngine.CallEventListener {
    private static final long MAX_WAKELOCK_MS = 2L * 60L * 60L * 1000L; // 2 hours

    private final LunaTgCallsEngine engine = new LunaTgCallsEngine();

    private volatile String activeCallId = null;
    private volatile boolean isVideoCall = false;
    private volatile boolean videoEnabled = false;
    private volatile String currentAudioRoute = "earpiece";
    private volatile String currentPeerName = "Звонок Luna";

    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private int savedAudioMode = AudioManager.MODE_NORMAL;
    private boolean savedSpeakerphone = false;
    private boolean audioSessionActive = false;

    private PowerManager.WakeLock partialWakeLock;
    private PowerManager.WakeLock proximityWakeLock;

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        // Keep call alive; ducking/transient loss handled cleanly by OS audio routing
    };

    @Override
    public void load() {
        super.load();
        Context ctx = getContext();
        if (ctx != null) {
            audioManager = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        }
        LunaCallForegroundService.setActionListener(() -> {
            String callId = activeCallId;
            if (callId != null) {
                teardownCall(callId, "notification_hangup");
            }
        });
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        boolean supported = engine.isSupported();
        ret.put("supported", supported);
        ret.put("libraryVersion", supported ? engine.getLibraryVersion() : "");
        if (!supported) {
            String reason = engine.getLoadError();
            ret.put("reason", reason != null ? reason : "native_unavailable");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void startCall(PluginCall call) {
        String callId = call.getString("callId", "");
        String authKeyBase64 = call.getString("authKeyBase64", "");
        boolean isOutgoing = Boolean.TRUE.equals(call.getBoolean("isOutgoing", true));
        int layer = call.getInt("layer", 93);
        String version = call.getString("version", "11.0.0");
        boolean isVideo = Boolean.TRUE.equals(call.getBoolean("isVideo", false));
        boolean enableP2p = Boolean.TRUE.equals(call.getBoolean("enableP2p", true));
        int maxBitrateKbps = call.getInt("maxBitrateKbps", 0);
        String dataSaving = call.getString("dataSaving", "never");
        String customParams = call.getString("customParametersJson", "{}");
        String peerName = call.getString("peerName", "Звонок Luna");
        JSArray connections = call.getArray("connections", new JSArray());

        if (callId == null || callId.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("error", "missing_call_id");
            call.resolve(ret);
            return;
        }

        byte[] authKey;
        try {
            authKey = Base64.decode(authKeyBase64 != null ? authKeyBase64.trim() : "", Base64.DEFAULT);
        } catch (IllegalArgumentException err) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("error", "invalid_auth_key_base64");
            call.resolve(ret);
            return;
        }

        if (authKey.length != 256) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("error", "invalid_auth_key_length");
            call.resolve(ret);
            return;
        }

        if (!engine.isSupported()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            String reason = engine.getLoadError();
            ret.put("error", reason != null ? reason : "native_library_missing");
            call.resolve(ret);
            return;
        }

        if (activeCallId != null && !activeCallId.equals(callId)) {
            teardownCall(activeCallId, "replaced");
        }

        activeCallId = callId.trim();
        isVideoCall = isVideo;
        videoEnabled = isVideo;
        currentPeerName = (peerName != null && !peerName.trim().isEmpty()) ? peerName.trim() : "Звонок Luna";
        currentAudioRoute = isVideo ? "speaker" : "earpiece";

        activateAudioSession(currentAudioRoute);
        acquireWakeLocks();
        startOrUpdateForegroundService(LunaCallForegroundService.ACTION_START, "Соединение…", 0L);

        boolean started = engine.startCall(
            activeCallId,
            isOutgoing,
            authKey,
            layer,
            version != null ? version : "11.0.0",
            connections != null ? connections.toString() : "[]",
            isVideo,
            enableP2p,
            Math.max(0, maxBitrateKbps),
            dataSaving != null ? dataSaving : "never",
            customParams != null ? customParams : "{}",
            this
        );

        if (!started) {
            releaseWakeLocks();
            deactivateAudioSession();
            stopForegroundService();
            activeCallId = null;
        }

        JSObject ret = new JSObject();
        ret.put("started", started);
        if (!started) {
            ret.put("error", "engine_start_failed");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void receiveSignalingData(PluginCall call) {
        String callId = call.getString("callId", "");
        String dataBase64 = call.getString("dataBase64", "");
        if (callId == null || callId.isEmpty() || dataBase64 == null || dataBase64.isEmpty()) {
            call.resolve();
            return;
        }
        try {
            byte[] data = Base64.decode(dataBase64.trim(), Base64.DEFAULT);
            engine.receiveSignalingData(callId, data);
        } catch (IllegalArgumentException ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void setMuted(PluginCall call) {
        boolean muted = Boolean.TRUE.equals(call.getBoolean("muted", false));
        engine.setMuted(muted);
        if (audioManager != null) {
            try {
                // Never lock the global hardware mic mute on Android when WebView WebRTC
                // controls mute per-track; only ensure OS mic is unmuted defensively.
                if (!muted) {
                    audioManager.setMicrophoneMute(false);
                }
            } catch (Throwable ignored) {}
        }
        call.resolve();
    }

    @PluginMethod
    public void setAudioRoute(PluginCall call) {
        String route = call.getString("route", "earpiece");
        if (route == null || route.trim().isEmpty()) {
            route = "earpiece";
        }
        currentAudioRoute = route.trim();
        applyAudioRoute(currentAudioRoute);
        updateProximityWakeLock();
        call.resolve();
    }

    @PluginMethod
    public void setVideoEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        videoEnabled = enabled;
        engine.setVideoEnabled(enabled);
        updateProximityWakeLock();
        call.resolve();
    }

    @PluginMethod
    public void switchCamera(PluginCall call) {
        String facing = engine.switchCamera();
        JSObject ret = new JSObject();
        ret.put("facing", facing);
        call.resolve(ret);
    }

    @PluginMethod
    public void setScreenShare(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        engine.setScreenShare(enabled);
        call.resolve();
    }

    @PluginMethod
    public void prepareAudioSession(PluginCall call) {
        String callId = call.getString("callId", "");
        String route = call.getString("route", "");
        boolean isVideo = Boolean.TRUE.equals(call.getBoolean("isVideo", false));
        String peerName = call.getString("peerName", "Звонок Luna");

        String cleanId = (callId != null && !callId.trim().isEmpty())
            ? callId.trim()
            : ("web_" + System.currentTimeMillis());

        if (activeCallId != null && !activeCallId.equals(cleanId)) {
            releaseAudioSessionInternal(false);
        }

        activeCallId = cleanId;
        isVideoCall = isVideo;
        videoEnabled = isVideo;
        currentPeerName = (peerName != null && !peerName.trim().isEmpty()) ? peerName.trim() : "Звонок Luna";
        currentAudioRoute = (route != null && !route.trim().isEmpty())
            ? route.trim()
            : (isVideo ? "speaker" : "earpiece");

        activateAudioSession(currentAudioRoute);
        acquireWakeLocks();
        startOrUpdateForegroundService(LunaCallForegroundService.ACTION_START, "Соединение…", 0L);

        JSObject ret = new JSObject();
        ret.put("active", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateAudioSessionState(PluginCall call) {
        String state = call.getString("state", "");
        String peerName = call.getString("peerName", "");
        Boolean isVideoObj = call.getBoolean("isVideo");

        if (peerName != null && !peerName.trim().isEmpty()) {
            currentPeerName = peerName.trim();
        }
        if (isVideoObj != null) {
            isVideoCall = Boolean.TRUE.equals(isVideoObj);
            videoEnabled = isVideoCall;
            updateProximityWakeLock();
        }

        if ("established".equals(state)) {
            startOrUpdateForegroundService(
                LunaCallForegroundService.ACTION_UPDATE,
                "Идёт разговор",
                System.currentTimeMillis()
            );
        } else if ("reconnecting".equals(state)) {
            startOrUpdateForegroundService(
                LunaCallForegroundService.ACTION_UPDATE,
                "Переподключение…",
                0L
            );
        } else if ("connecting".equals(state)) {
            startOrUpdateForegroundService(
                LunaCallForegroundService.ACTION_UPDATE,
                "Соединение…",
                0L
            );
        }
        call.resolve();
    }

    @PluginMethod
    public void releaseAudioSession(PluginCall call) {
        releaseAudioSessionInternal(true);
        call.resolve();
    }

    private void releaseAudioSessionInternal(boolean clearActiveId) {
        if (clearActiveId) {
            activeCallId = null;
        }
        isVideoCall = false;
        videoEnabled = false;
        releaseWakeLocks();
        deactivateAudioSession();
        stopForegroundService();
    }

    @PluginMethod
    public void stopCall(PluginCall call) {
        String callId = call.getString("callId", "");
        String reason = call.getString("reason", "hangup");
        String target = (callId != null && !callId.isEmpty()) ? callId : activeCallId;
        if (target != null) {
            teardownCall(target, reason != null ? reason : "hangup");
        } else {
            releaseAudioSessionInternal(true);
        }
        call.resolve();
    }

    @Override
    public void onSignalingData(@NonNull String callId, @NonNull byte[] data) {
        JSObject payload = new JSObject();
        payload.put("callId", callId);
        payload.put("dataBase64", Base64.encodeToString(data, Base64.NO_WRAP));
        notifyListeners("signalingData", payload);
    }

    @Override
    public void onStateChanged(@NonNull String callId, @NonNull String state, @Nullable String detail) {
        JSObject payload = new JSObject();
        payload.put("callId", callId);
        payload.put("state", state);
        if (detail != null) {
            payload.put("detail", detail);
        }
        notifyListeners("stateChanged", payload);

        if ("established".equals(state)) {
            startOrUpdateForegroundService(
                LunaCallForegroundService.ACTION_UPDATE,
                "Идёт разговор",
                System.currentTimeMillis()
            );
        } else if ("reconnecting".equals(state)) {
            startOrUpdateForegroundService(
                LunaCallForegroundService.ACTION_UPDATE,
                "Переподключение…",
                0L
            );
        } else if ("ended".equals(state) || "failed".equals(state)) {
            if (callId.equals(activeCallId)) {
                releaseWakeLocks();
                deactivateAudioSession();
                stopForegroundService();
                activeCallId = null;
            }
        }
    }

    @Override
    public void onSignalBars(@NonNull String callId, int bars) {
        JSObject payload = new JSObject();
        payload.put("callId", callId);
        payload.put("bars", Math.max(1, Math.min(4, bars)));
        notifyListeners("signalBars", payload);
    }

    @Override
    public void onRemoteMediaState(
        @NonNull String callId,
        @NonNull String audioState,
        @NonNull String videoState
    ) {
        JSObject payload = new JSObject();
        payload.put("callId", callId);
        payload.put("audioState", audioState);
        payload.put("videoState", videoState);
        notifyListeners("remoteMediaState", payload);
    }

    @Override
    public void onError(@NonNull String callId, @NonNull String code, @NonNull String message) {
        JSObject payload = new JSObject();
        payload.put("callId", callId);
        payload.put("code", code);
        payload.put("message", message);
        notifyListeners("error", payload);
    }

    private void teardownCall(@NonNull String callId, @NonNull String reason) {
        if (callId.equals(activeCallId)) {
            activeCallId = null;
        }
        engine.stopCall(callId, reason);
        releaseWakeLocks();
        deactivateAudioSession();
        stopForegroundService();

        JSObject payload = new JSObject();
        payload.put("callId", callId);
        payload.put("state", "ended");
        payload.put("detail", reason);
        notifyListeners("stateChanged", payload);
    }

    @SuppressWarnings("deprecation")
    private void activateAudioSession(@NonNull String initialRoute) {
        if (audioManager == null) return;
        try {
            if (!audioSessionActive) {
                savedAudioMode = audioManager.getMode();
                savedSpeakerphone = audioManager.isSpeakerphoneOn();
                audioSessionActive = true;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                )
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(false)
                    .setOnAudioFocusChangeListener(focusChangeListener)
                    .build();
                audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                audioManager.requestAudioFocus(
                    focusChangeListener,
                    AudioManager.STREAM_VOICE_CALL,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                );
            }

            audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
            audioManager.setMicrophoneMute(false);
            applyAudioRoute(initialRoute);
        } catch (Throwable ignored) {}
    }

    @SuppressWarnings("deprecation")
    private void applyAudioRoute(@NonNull String route) {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                int targetType;
                switch (route) {
                    case "speaker":
                        targetType = AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
                        break;
                    case "bluetooth":
                        targetType = AudioDeviceInfo.TYPE_BLUETOOTH_SCO;
                        break;
                    case "headset":
                        targetType = AudioDeviceInfo.TYPE_WIRED_HEADSET;
                        break;
                    default:
                        targetType = AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
                        break;
                }
                List<AudioDeviceInfo> devices = audioManager.getAvailableCommunicationDevices();
                AudioDeviceInfo chosen = null;
                for (AudioDeviceInfo dev : devices) {
                    int type = dev.getType();
                    if (type == targetType) {
                        chosen = dev;
                        break;
                    }
                    if ("headset".equals(route)
                        && (type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
                            || type == AudioDeviceInfo.TYPE_USB_HEADSET)) {
                        chosen = dev;
                        break;
                    }
                }
                if (chosen != null) {
                    audioManager.setCommunicationDevice(chosen);
                } else if ("earpiece".equals(route)) {
                    audioManager.clearCommunicationDevice();
                }
                return;
            }

            if ("bluetooth".equals(route)) {
                audioManager.setSpeakerphoneOn(false);
                audioManager.startBluetoothSco();
                audioManager.setBluetoothScoOn(true);
            } else {
                if (audioManager.isBluetoothScoOn()) {
                    audioManager.setBluetoothScoOn(false);
                    audioManager.stopBluetoothSco();
                }
                audioManager.setSpeakerphoneOn("speaker".equals(route));
            }
        } catch (Throwable ignored) {}
    }

    @SuppressWarnings("deprecation")
    private void deactivateAudioSession() {
        if (audioManager == null || !audioSessionActive) return;
        audioSessionActive = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice();
            } else if (audioManager.isBluetoothScoOn()) {
                audioManager.setBluetoothScoOn(false);
                audioManager.stopBluetoothSco();
            }
            audioManager.setMicrophoneMute(false);
            audioManager.setSpeakerphoneOn(savedSpeakerphone);
            audioManager.setMode(savedAudioMode);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
                audioFocusRequest = null;
            } else {
                audioManager.abandonAudioFocus(focusChangeListener);
            }
        } catch (Throwable ignored) {}
    }

    private void acquireWakeLocks() {
        Context ctx = getContext();
        if (ctx == null) return;
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        if (pm == null) return;
        try {
            if (partialWakeLock == null) {
                partialWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "luna:call_cpu");
                partialWakeLock.setReferenceCounted(false);
            }
            if (!partialWakeLock.isHeld()) {
                partialWakeLock.acquire(MAX_WAKELOCK_MS);
            }
        } catch (Throwable ignored) {}
        updateProximityWakeLock();
    }

    private void updateProximityWakeLock() {
        Context ctx = getContext();
        if (ctx == null) return;
        boolean shouldUseProximity =
            activeCallId != null
                && !isVideoCall
                && !videoEnabled
                && "earpiece".equals(currentAudioRoute);

        try {
            if (shouldUseProximity) {
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                if (pm == null) return;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP
                    && pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
                    if (proximityWakeLock == null) {
                        proximityWakeLock = pm.newWakeLock(
                            PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK,
                            "luna:call_proximity"
                        );
                        proximityWakeLock.setReferenceCounted(false);
                    }
                    if (!proximityWakeLock.isHeld()) {
                        proximityWakeLock.acquire(MAX_WAKELOCK_MS);
                    }
                }
            } else if (proximityWakeLock != null && proximityWakeLock.isHeld()) {
                proximityWakeLock.release();
            }
        } catch (Throwable ignored) {}
    }

    private void releaseWakeLocks() {
        try {
            if (proximityWakeLock != null && proximityWakeLock.isHeld()) {
                proximityWakeLock.release();
            }
        } catch (Throwable ignored) {}
        try {
            if (partialWakeLock != null && partialWakeLock.isHeld()) {
                partialWakeLock.release();
            }
        } catch (Throwable ignored) {}
    }

    private void startOrUpdateForegroundService(
        @NonNull String action,
        @NonNull String statusText,
        long connectedAtMs
    ) {
        Context ctx = getContext();
        if (ctx == null) return;
        try {
            Intent intent = new Intent(ctx, LunaCallForegroundService.class);
            intent.setAction(action);
            intent.putExtra(LunaCallForegroundService.EXTRA_PEER_NAME, currentPeerName);
            intent.putExtra(LunaCallForegroundService.EXTRA_STATUS_TEXT, statusText);
            intent.putExtra(LunaCallForegroundService.EXTRA_IS_VIDEO, isVideoCall || videoEnabled);
            if (connectedAtMs > 0L) {
                intent.putExtra(LunaCallForegroundService.EXTRA_CONNECTED_AT, connectedAtMs);
            }
            if (LunaCallForegroundService.ACTION_START.equals(action)
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(ctx, intent);
            } else {
                ctx.startService(intent);
            }
        } catch (Throwable ignored) {}
    }

    private void stopForegroundService() {
        Context ctx = getContext();
        if (ctx == null) return;
        try {
            Intent intent = new Intent(ctx, LunaCallForegroundService.class);
            intent.setAction(LunaCallForegroundService.ACTION_STOP);
            ctx.startService(intent);
        } catch (Throwable ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        LunaCallForegroundService.setActionListener(null);
        String callId = activeCallId;
        if (callId != null) {
            teardownCall(callId, "activity_destroyed");
        } else {
            releaseWakeLocks();
            deactivateAudioSession();
            stopForegroundService();
        }
        super.handleOnDestroy();
    }
}
