package __PACKAGE__;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

/**
 * Тонкий JNI-адаптер к нативной C++ библиотеке `libluna_tgcalls.so` (tgcalls + libwebrtc).
 * Загружается безопасно: если нативный бинарник ещё не включён в сборку APK,
 * движок не падает и корректно возвращает supported = false.
 */
public class LunaTgCallsEngine {
    public interface CallEventListener {
        void onSignalingData(@NonNull String callId, @NonNull byte[] data);
        void onStateChanged(@NonNull String callId, @NonNull String state, @Nullable String detail);
        void onSignalBars(@NonNull String callId, int bars);
        void onRemoteMediaState(
            @NonNull String callId,
            @NonNull String audioState,
            @NonNull String videoState
        );
        void onError(@NonNull String callId, @NonNull String code, @NonNull String message);
    }

    private static final String NATIVE_LIB_NAME = "luna_tgcalls";
    private static volatile boolean loadAttempted = false;
    private static volatile boolean nativeLoaded = false;
    private static volatile String loadError = null;

    public static synchronized boolean ensureLoaded() {
        if (loadAttempted) {
            return nativeLoaded;
        }
        loadAttempted = true;
        try {
            System.loadLibrary(NATIVE_LIB_NAME);
            nativeLoaded = true;
            loadError = null;
        } catch (UnsatisfiedLinkError err) {
            nativeLoaded = false;
            loadError = "native_library_missing";
        } catch (Throwable err) {
            nativeLoaded = false;
            loadError = err.getClass().getSimpleName();
        }
        return nativeLoaded;
    }

    public boolean isSupported() {
        return ensureLoaded();
    }

    @Nullable
    public String getLoadError() {
        ensureLoaded();
        return loadError;
    }

    @NonNull
    public String getLibraryVersion() {
        if (!ensureLoaded()) {
            return "";
        }
        try {
            String ver = nativeGetVersion();
            return ver != null ? ver : "";
        } catch (Throwable ignored) {
            return "";
        }
    }

    public boolean startCall(
        @NonNull String callId,
        boolean isOutgoing,
        @NonNull byte[] authKey,
        int layer,
        @NonNull String version,
        @NonNull String connectionsJson,
        boolean isVideo,
        boolean enableP2p,
        int maxBitrateKbps,
        @NonNull String dataSaving,
        @NonNull String customParametersJson,
        @NonNull CallEventListener listener
    ) {
        if (!ensureLoaded()) {
            return false;
        }
        if (authKey.length != 256) {
            listener.onError(callId, "invalid_auth_key", "Expected 256-byte authKey");
            return false;
        }
        try {
            return nativeStartCall(
                callId,
                isOutgoing,
                authKey,
                layer,
                version,
                connectionsJson,
                isVideo,
                enableP2p,
                maxBitrateKbps,
                dataSaving,
                customParametersJson,
                listener
            );
        } catch (Throwable err) {
            listener.onError(
                callId,
                "native_start_error",
                err.getMessage() != null ? err.getMessage() : err.getClass().getSimpleName()
            );
            return false;
        }
    }

    public void receiveSignalingData(@NonNull String callId, @NonNull byte[] data) {
        if (!nativeLoaded || data.length == 0) return;
        try {
            nativeReceiveSignalingData(callId, data);
        } catch (Throwable ignored) {}
    }

    public void setMuted(boolean muted) {
        if (!nativeLoaded) return;
        try {
            nativeSetMuted(muted);
        } catch (Throwable ignored) {}
    }

    public void setVideoEnabled(boolean enabled) {
        if (!nativeLoaded) return;
        try {
            nativeSetVideoEnabled(enabled);
        } catch (Throwable ignored) {}
    }

    @NonNull
    public String switchCamera() {
        if (!nativeLoaded) return "user";
        try {
            String facing = nativeSwitchCamera();
            return "environment".equals(facing) ? "environment" : "user";
        } catch (Throwable ignored) {
            return "user";
        }
    }

    public void setScreenShare(boolean enabled) {
        if (!nativeLoaded) return;
        try {
            nativeSetScreenShare(enabled);
        } catch (Throwable ignored) {}
    }

    public void stopCall(@NonNull String callId, @Nullable String reason) {
        if (!nativeLoaded) return;
        try {
            nativeStopCall(callId, reason != null ? reason : "hangup");
        } catch (Throwable ignored) {}
    }

    // Native JNI entry points implemented by libluna_tgcalls.so (Stage 3).
    private static native String nativeGetVersion();

    private static native boolean nativeStartCall(
        String callId,
        boolean isOutgoing,
        byte[] authKey,
        int layer,
        String version,
        String connectionsJson,
        boolean isVideo,
        boolean enableP2p,
        int maxBitrateKbps,
        String dataSaving,
        String customParametersJson,
        CallEventListener listener
    );

    private static native void nativeReceiveSignalingData(String callId, byte[] data);

    private static native void nativeSetMuted(boolean muted);

    private static native void nativeSetVideoEnabled(boolean enabled);

    private static native String nativeSwitchCamera();

    private static native void nativeSetScreenShare(boolean enabled);

    private static native void nativeStopCall(String callId, String reason);
}
