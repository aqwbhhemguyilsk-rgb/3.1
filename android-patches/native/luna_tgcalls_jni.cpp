#include <jni.h>
#include <android/log.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <cctype>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <memory>
#include <mutex>
#include <string>
#include <type_traits>
#include <utility>
#include <vector>

#include "tgcalls/Instance.h"
#include "tgcalls/VideoCaptureInterface.h"

#if defined(LUNA_TGCALLS_HAS_V1)
#include "tgcalls/InstanceImpl.h"
#endif

#if defined(LUNA_TGCALLS_HAS_V2)
#include "tgcalls/v2/InstanceV2Impl.h"
#endif

#if defined(LUNA_TGCALLS_HAS_V2_REF)
#include "tgcalls/v2/InstanceV2ReferenceImpl.h"
#endif

#if defined(LUNA_TGCALLS_HAS_V2_COMPAT)
#include "tgcalls/v2/InstanceV2CompatImpl.h"
#endif

#if defined(LUNA_TGCALLS_PROVIDE_PLATFORM_INTERFACE)
#include "tgcalls/platform/PlatformInterface.h"
#include "api/video_codecs/builtin_video_decoder_factory.h"
#include "api/video_codecs/builtin_video_encoder_factory.h"
#endif

#ifndef LUNA_JNI_CLASS_NAME
#define LUNA_JNI_CLASS_NAME "com/luna/gram/LunaTgCallsEngine"
#endif

#ifndef LUNA_LOG_TAG
#define LUNA_LOG_TAG "LunaTgCallsJNI"
#endif

#define LUNA_LOGI(...) __android_log_print(ANDROID_LOG_INFO, LUNA_LOG_TAG, __VA_ARGS__)
#define LUNA_LOGW(...) __android_log_print(ANDROID_LOG_WARN, LUNA_LOG_TAG, __VA_ARGS__)
#define LUNA_LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LUNA_LOG_TAG, __VA_ARGS__)

#if defined(LUNA_TGCALLS_PROVIDE_PLATFORM_INTERFACE)
namespace tgcalls {

// Standalone PlatformInterface implementation for Luna-Gram Android APK.
// Uses WebRTC's built-in software video codec factories instead of looking up
// org/telegram/messenger/voip/VideoCapturerDevice (which does not exist here).
class LunaPlatformInterface final : public PlatformInterface {
public:
    void configurePlatformAudio(int /*numChannels*/) override {}

    std::unique_ptr<webrtc::NetworkMonitorFactory> createNetworkMonitorFactory() override {
        return nullptr;
    }

    std::unique_ptr<webrtc::VideoEncoderFactory> makeVideoEncoderFactory(
        bool /*preferHardwareEncoding*/,
        bool /*isScreencast*/
    ) override {
        return webrtc::CreateBuiltinVideoEncoderFactory();
    }

    std::unique_ptr<webrtc::VideoDecoderFactory> makeVideoDecoderFactory() override {
        return webrtc::CreateBuiltinVideoDecoderFactory();
    }

    bool supportsEncoding(const std::string& codecName) override {
        return codecName == "VP8" || codecName == "VP9" || codecName == "H264";
    }

    webrtc::scoped_refptr<webrtc::VideoTrackSourceInterface> makeVideoSource(
        webrtc::Thread* /*signalingThread*/,
        webrtc::Thread* /*workerThread*/
    ) override {
        return nullptr;
    }

    void adaptVideoSource(
        webrtc::scoped_refptr<webrtc::VideoTrackSourceInterface> /*videoSource*/,
        int /*width*/,
        int /*height*/,
        int /*fps*/
    ) override {}

    std::unique_ptr<VideoCapturerInterface> makeVideoCapturer(
        webrtc::scoped_refptr<webrtc::VideoTrackSourceInterface> /*source*/,
        std::string /*deviceId*/,
        std::function<void(VideoState)> /*stateUpdated*/,
        std::function<void(PlatformCaptureInfo)> /*captureInfoUpdated*/,
        std::shared_ptr<PlatformContext> /*platformContext*/,
        std::pair<int, int>& outResolution
    ) override {
        outResolution = {0, 0};
        return nullptr;
    }
};

std::unique_ptr<PlatformInterface> CreatePlatformInterface() {
    return std::make_unique<LunaPlatformInterface>();
}

}  // namespace tgcalls
#endif  // LUNA_TGCALLS_PROVIDE_PLATFORM_INTERFACE

namespace {

// ---------------------------------------------------------------------------
// SFINAE helpers so this bridge compiles cleanly against BOTH modern
// TelegramMessenger/tgcalls (android-m159, 23-field Descriptor with `version`,
// no `Config::protocolVersion`, `webrtc::scoped_refptr`) AND older forks
// (master / DrKLO, 17-field Descriptor starting with `Config`).
// ---------------------------------------------------------------------------
template <typename T, typename = void>
struct HasCustomParameters : std::false_type {};

template <typename T>
struct HasCustomParameters<T, std::void_t<decltype(std::declval<T&>().customParameters)>>
    : std::true_type {};

template <typename T, typename = void>
struct HasProtocolVersion : std::false_type {};

template <typename T>
struct HasProtocolVersion<T, std::void_t<decltype(std::declval<T&>().protocolVersion)>>
    : std::true_type {};

template <typename T, typename = void>
struct HasDescriptorVersion : std::false_type {};

template <typename T>
struct HasDescriptorVersion<T, std::void_t<decltype(std::declval<T&>().version)>>
    : std::true_type {};

template <typename T, typename = void>
struct HasInitialNetworkType : std::false_type {};

template <typename T>
struct HasInitialNetworkType<T, std::void_t<decltype(std::declval<T&>().initialNetworkType)>>
    : std::true_type {};

template <typename T, typename = void>
struct HasRtcServerIsTcp : std::false_type {};

template <typename T>
struct HasRtcServerIsTcp<T, std::void_t<decltype(std::declval<T&>().isTcp)>>
    : std::true_type {};

template <typename T, typename = void>
struct HasRtcServerId : std::false_type {};

template <typename T>
struct HasRtcServerId<T, std::void_t<decltype(std::declval<T&>().id)>>
    : std::true_type {};

template <typename ConfigT>
void ApplyCustomParameters(ConfigT& cfg, const std::string& json) {
    if constexpr (HasCustomParameters<ConfigT>::value) {
        cfg.customParameters = json;
    } else {
        (void)cfg;
        (void)json;
    }
}

template <typename ConfigT>
void ApplyLegacyProtocolVersion(ConfigT& cfg, const std::string& selectedVersion) {
    if constexpr (HasProtocolVersion<ConfigT>::value) {
        using ProtoEnum = std::decay_t<decltype(cfg.protocolVersion)>;
        cfg.protocolVersion = (selectedVersion == "2.7.7" || selectedVersion == "2.4.4")
            ? ProtoEnum::V0
            : ProtoEnum::V1;
    } else {
        (void)cfg;
        (void)selectedVersion;
    }
}

template <typename DescriptorT>
void ApplyDescriptorVersion(DescriptorT& desc, const std::string& version) {
    if constexpr (HasDescriptorVersion<DescriptorT>::value) {
        desc.version = version;
    } else {
        (void)desc;
        (void)version;
    }
}

template <typename DescriptorT>
void ApplyDescriptorNetworkType(DescriptorT& desc, tgcalls::NetworkType type) {
    if constexpr (HasInitialNetworkType<DescriptorT>::value) {
        desc.initialNetworkType = type;
    } else {
        (void)desc;
        (void)type;
    }
}

template <typename RtcServerT>
void ApplyRtcServerTcp(RtcServerT& srv, bool isTcp) {
    if constexpr (HasRtcServerIsTcp<RtcServerT>::value) {
        srv.isTcp = isTcp;
    } else {
        (void)srv;
        (void)isTcp;
    }
}

template <typename RtcServerT>
void ApplyRtcServerId(RtcServerT& srv, uint8_t id) {
    if constexpr (HasRtcServerId<RtcServerT>::value) {
        srv.id = id;
    } else {
        (void)srv;
        (void)id;
    }
}

// ---------------------------------------------------------------------------
// Ring buffer of recent [tgcalls] log lines for actionable onError diagnostics
// ---------------------------------------------------------------------------
std::mutex g_logMutex;
std::deque<std::string> g_recentLogs;
constexpr size_t kMaxRecentLogs = 16;

void RecordDiagnosticLog(const std::string& msg) {
    if (msg.empty()) return;
    std::lock_guard<std::mutex> lock(g_logMutex);
    g_recentLogs.push_back(msg.size() > 220 ? msg.substr(0, 220) : msg);
    while (g_recentLogs.size() > kMaxRecentLogs) {
        g_recentLogs.pop_front();
    }
}

void ClearDiagnosticLogs() {
    std::lock_guard<std::mutex> lock(g_logMutex);
    g_recentLogs.clear();
}

std::string GetLastDiagnosticHint() {
    std::lock_guard<std::mutex> lock(g_logMutex);
    for (auto it = g_recentLogs.rbegin(); it != g_recentLogs.rend(); ++it) {
        if (it->find("ERROR") != std::string::npos ||
            it->find("Failed") != std::string::npos ||
            it->find("failed") != std::string::npos ||
            it->find("decrypt") != std::string::npos ||
            it->find("protocol") != std::string::npos ||
            it->find("version") != std::string::npos ||
            it->find("AudioDevice") != std::string::npos) {
            return *it;
        }
    }
    return g_recentLogs.empty() ? std::string() : g_recentLogs.back();
}

// ---------------------------------------------------------------------------
// Explicit tgcalls implementation registration (safe across static linking)
// ---------------------------------------------------------------------------
void EnsureTgCallsRegistered() {
    static std::once_flag once;
    std::call_once(once, []() {
#if defined(LUNA_TGCALLS_HAS_V1)
        tgcalls::Register<tgcalls::InstanceImpl>();
#endif
#if defined(LUNA_TGCALLS_HAS_V2)
        tgcalls::Register<tgcalls::InstanceV2Impl>();
#endif
#if defined(LUNA_TGCALLS_HAS_V2_REF)
        tgcalls::Register<tgcalls::InstanceV2ReferenceImpl>();
#endif
#if defined(LUNA_TGCALLS_HAS_V2_COMPAT)
        tgcalls::Register<tgcalls::InstanceV2CompatImpl>();
#endif
        tgcalls::SetLoggingFunction([](const std::string& msg) {
            RecordDiagnosticLog(msg);
            LUNA_LOGI("[tgcalls] %s", msg.c_str());
        });
    });
}

// ---------------------------------------------------------------------------
// Thread-safe JNI environment & Java listener callback helpers
// ---------------------------------------------------------------------------
JavaVM* g_javaVm = nullptr;

class JniEnvScope {
public:
    JniEnvScope() {
        if (!g_javaVm) return;
        const jint status = g_javaVm->GetEnv(reinterpret_cast<void**>(&env_), JNI_VERSION_1_6);
        if (status == JNI_OK) {
            return;
        }
        if (status == JNI_EDETACHED) {
            if (g_javaVm->AttachCurrentThread(&env_, nullptr) == JNI_OK) {
                attached_ = true;
            } else {
                env_ = nullptr;
            }
        }
    }

    ~JniEnvScope() {
        if (attached_ && g_javaVm) {
            g_javaVm->DetachCurrentThread();
        }
    }

    JniEnvScope(const JniEnvScope&) = delete;
    JniEnvScope& operator=(const JniEnvScope&) = delete;

    JNIEnv* get() const { return env_; }

private:
    JNIEnv* env_ = nullptr;
    bool attached_ = false;
};

struct ListenerMethods {
    jmethodID onSignalingData = nullptr;
    jmethodID onStateChanged = nullptr;
    jmethodID onSignalBars = nullptr;
    jmethodID onRemoteMediaState = nullptr;
    jmethodID onError = nullptr;
};

std::string JStringToUtf8(JNIEnv* env, jstring str) {
    if (!env || !str) return {};
    const char* chars = env->GetStringUTFChars(str, nullptr);
    if (!chars) return {};
    std::string out(chars);
    env->ReleaseStringUTFChars(str, chars);
    return out;
}

jstring Utf8ToJString(JNIEnv* env, const std::string& value) {
    if (!env) return nullptr;
    return env->NewStringUTF(value.c_str());
}

void ClearPendingException(JNIEnv* env) {
    if (env && env->ExceptionCheck()) {
        env->ExceptionClear();
    }
}

struct ListenerRef {
    jobject globalObj = nullptr;
    ListenerMethods methods;

    ~ListenerRef() {
        if (!globalObj) return;
        JniEnvScope scope;
        if (JNIEnv* env = scope.get()) {
            env->DeleteGlobalRef(globalObj);
        }
        globalObj = nullptr;
    }

    static std::shared_ptr<ListenerRef> Create(JNIEnv* env, jobject listenerObj) {
        if (!env || !listenerObj) return nullptr;
        jclass cls = env->GetObjectClass(listenerObj);
        if (!cls) {
            ClearPendingException(env);
            return nullptr;
        }
        auto ref = std::make_shared<ListenerRef>();
        ref->methods.onSignalingData =
            env->GetMethodID(cls, "onSignalingData", "(Ljava/lang/String;[B)V");
        ref->methods.onStateChanged =
            env->GetMethodID(cls, "onStateChanged", "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V");
        ref->methods.onSignalBars =
            env->GetMethodID(cls, "onSignalBars", "(Ljava/lang/String;I)V");
        ref->methods.onRemoteMediaState =
            env->GetMethodID(cls, "onRemoteMediaState", "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V");
        ref->methods.onError =
            env->GetMethodID(cls, "onError", "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V");
        env->DeleteLocalRef(cls);
        ClearPendingException(env);

        if (!ref->methods.onSignalingData || !ref->methods.onStateChanged ||
            !ref->methods.onSignalBars || !ref->methods.onRemoteMediaState ||
            !ref->methods.onError) {
            LUNA_LOGE("Failed to resolve one or more CallEventListener methods");
            return nullptr;
        }

        ref->globalObj = env->NewGlobalRef(listenerObj);
        if (!ref->globalObj) {
            return nullptr;
        }
        return ref;
    }

    void EmitSignalingData(const std::string& callId, const std::vector<uint8_t>& data) const {
        if (!globalObj || data.empty()) return;
        JniEnvScope scope;
        JNIEnv* env = scope.get();
        if (!env) return;
        jstring jCallId = Utf8ToJString(env, callId);
        jbyteArray jData = env->NewByteArray(static_cast<jsize>(data.size()));
        if (jCallId && jData) {
            env->SetByteArrayRegion(
                jData,
                0,
                static_cast<jsize>(data.size()),
                reinterpret_cast<const jbyte*>(data.data())
            );
            env->CallVoidMethod(globalObj, methods.onSignalingData, jCallId, jData);
            ClearPendingException(env);
        }
        if (jData) env->DeleteLocalRef(jData);
        if (jCallId) env->DeleteLocalRef(jCallId);
    }

    void EmitStateChanged(
        const std::string& callId,
        const std::string& state,
        const std::string& detail
    ) const {
        if (!globalObj) return;
        JniEnvScope scope;
        JNIEnv* env = scope.get();
        if (!env) return;
        jstring jCallId = Utf8ToJString(env, callId);
        jstring jState = Utf8ToJString(env, state);
        jstring jDetail = detail.empty() ? nullptr : Utf8ToJString(env, detail);
        if (jCallId && jState) {
            env->CallVoidMethod(globalObj, methods.onStateChanged, jCallId, jState, jDetail);
            ClearPendingException(env);
        }
        if (jDetail) env->DeleteLocalRef(jDetail);
        if (jState) env->DeleteLocalRef(jState);
        if (jCallId) env->DeleteLocalRef(jCallId);
    }

    void EmitSignalBars(const std::string& callId, int bars) const {
        if (!globalObj) return;
        JniEnvScope scope;
        JNIEnv* env = scope.get();
        if (!env) return;
        jstring jCallId = Utf8ToJString(env, callId);
        if (jCallId) {
            env->CallVoidMethod(globalObj, methods.onSignalBars, jCallId, static_cast<jint>(bars));
            ClearPendingException(env);
            env->DeleteLocalRef(jCallId);
        }
    }

    void EmitRemoteMediaState(
        const std::string& callId,
        const std::string& audioState,
        const std::string& videoState
    ) const {
        if (!globalObj) return;
        JniEnvScope scope;
        JNIEnv* env = scope.get();
        if (!env) return;
        jstring jCallId = Utf8ToJString(env, callId);
        jstring jAudio = Utf8ToJString(env, audioState);
        jstring jVideo = Utf8ToJString(env, videoState);
        if (jCallId && jAudio && jVideo) {
            env->CallVoidMethod(globalObj, methods.onRemoteMediaState, jCallId, jAudio, jVideo);
            ClearPendingException(env);
        }
        if (jVideo) env->DeleteLocalRef(jVideo);
        if (jAudio) env->DeleteLocalRef(jAudio);
        if (jCallId) env->DeleteLocalRef(jCallId);
    }

    void EmitError(
        const std::string& callId,
        const std::string& code,
        const std::string& message
    ) const {
        if (!globalObj) return;
        JniEnvScope scope;
        JNIEnv* env = scope.get();
        if (!env) return;
        jstring jCallId = Utf8ToJString(env, callId);
        jstring jCode = Utf8ToJString(env, code);
        jstring jMsg = Utf8ToJString(env, message);
        if (jCallId && jCode && jMsg) {
            env->CallVoidMethod(globalObj, methods.onError, jCallId, jCode, jMsg);
            ClearPendingException(env);
        }
        if (jMsg) env->DeleteLocalRef(jMsg);
        if (jCode) env->DeleteLocalRef(jCode);
        if (jCallId) env->DeleteLocalRef(jCallId);
    }
};

// ---------------------------------------------------------------------------
// Minimal dependency-free RFC 8259 Base64 & connections JSON parser
// ---------------------------------------------------------------------------
std::vector<uint8_t> DecodeBase64(const std::string& input) {
    static constexpr std::array<int8_t, 256> kTable = []() {
        std::array<int8_t, 256> t{};
        t.fill(-1);
        for (int i = 'A'; i <= 'Z'; ++i) t[static_cast<size_t>(i)] = static_cast<int8_t>(i - 'A');
        for (int i = 'a'; i <= 'z'; ++i) t[static_cast<size_t>(i)] = static_cast<int8_t>(i - 'a' + 26);
        for (int i = '0'; i <= '9'; ++i) t[static_cast<size_t>(i)] = static_cast<int8_t>(i - '0' + 52);
        t[static_cast<size_t>('+')] = 62;
        t[static_cast<size_t>('/')] = 63;
        return t;
    }();

    std::vector<uint8_t> out;
    out.reserve((input.size() * 3) / 4);
    int val = 0;
    int bits = -8;
    for (unsigned char c : input) {
        if (c == '=') break;
        const int8_t d = kTable[static_cast<size_t>(c)];
        if (d < 0) continue;
        val = (val << 6) | d;
        bits += 6;
        if (bits >= 0) {
            out.push_back(static_cast<uint8_t>((val >> bits) & 0xFF));
            bits -= 8;
        }
    }
    return out;
}

class MiniJsonParser {
public:
    explicit MiniJsonParser(const std::string& src) : src_(src) {}

    bool ParseConnections(
        std::vector<tgcalls::Endpoint>& outEndpoints,
        std::vector<tgcalls::RtcServer>& outRtcServers
    ) {
        SkipWs();
        if (!Consume('[')) return false;
        SkipWs();
        if (Consume(']')) return true;

        while (pos_ < src_.size()) {
            SkipWs();
            if (!ParseConnectionObject(outEndpoints, outRtcServers)) {
                return false;
            }
            SkipWs();
            if (Consume(']')) return true;
            if (!Consume(',')) return false;
        }
        return false;
    }

private:
    struct RawConnection {
        std::string type;
        std::string id;
        std::string ip;
        std::string ipv6;
        uint16_t port = 0;
        std::string peerTagBase64;
        std::string username;
        std::string password;
        bool turn = false;
        bool stun = false;
    };

    bool ParseConnectionObject(
        std::vector<tgcalls::Endpoint>& outEndpoints,
        std::vector<tgcalls::RtcServer>& outRtcServers
    ) {
        if (!Consume('{')) return false;
        SkipWs();
        if (Consume('}')) return true;

        RawConnection conn;
        while (pos_ < src_.size()) {
            SkipWs();
            std::string key;
            if (!ParseString(key)) return false;
            SkipWs();
            if (!Consume(':')) return false;
            SkipWs();

            if (key == "type") {
                if (!ParseString(conn.type)) return false;
            } else if (key == "id") {
                if (Peek() == '"') {
                    if (!ParseString(conn.id)) return false;
                } else {
                    int64_t num = 0;
                    if (!ParseInt64(num)) return false;
                    conn.id = std::to_string(num);
                }
            } else if (key == "ip") {
                if (!ParseString(conn.ip)) return false;
            } else if (key == "ipv6") {
                if (!ParseString(conn.ipv6)) return false;
            } else if (key == "peerTagBase64") {
                if (!ParseString(conn.peerTagBase64)) return false;
            } else if (key == "username") {
                if (!ParseString(conn.username)) return false;
            } else if (key == "password") {
                if (!ParseString(conn.password)) return false;
            } else if (key == "port") {
                int64_t portNum = 0;
                if (!ParseInt64(portNum)) return false;
                if (portNum >= 0 && portNum <= 65535) {
                    conn.port = static_cast<uint16_t>(portNum);
                }
            } else if (key == "turn") {
                if (!ParseBool(conn.turn)) return false;
            } else if (key == "stun") {
                if (!ParseBool(conn.stun)) return false;
            } else {
                if (!SkipValue()) return false;
            }

            SkipWs();
            if (Consume('}')) break;
            if (!Consume(',')) return false;
        }

        if (conn.port == 0) return true;

        if (conn.type == "webrtc") {
            const std::string host = !conn.ip.empty() ? conn.ip : conn.ipv6;
            if (!host.empty()) {
                if (conn.turn && !conn.username.empty() && !conn.password.empty()) {
                    tgcalls::RtcServer srv;
                    // ReflectorRelayPortFactory requires a non-zero server id;
                    // leaving it 0 causes every Telegram reflector relay to be dropped.
                    ApplyRtcServerId(srv, nextRtcServerId_++);
                    if (nextRtcServerId_ == 0) nextRtcServerId_ = 1;
                    srv.host = host;
                    srv.port = conn.port;
                    srv.login = conn.username;
                    srv.password = conn.password;
                    srv.isTurn = true;
                    ApplyRtcServerTcp(srv, false);
                    outRtcServers.push_back(std::move(srv));
                }
                if (conn.stun || !conn.turn) {
                    tgcalls::RtcServer srv;
                    srv.host = host;
                    srv.port = conn.port;
                    srv.isTurn = false;
                    ApplyRtcServerTcp(srv, false);
                    outRtcServers.push_back(std::move(srv));
                }
            }
            return true;
        }

        if (!conn.ip.empty() || !conn.ipv6.empty()) {
            tgcalls::Endpoint ep;
            char* endPtr = nullptr;
            ep.endpointId = static_cast<int64_t>(std::strtoll(conn.id.c_str(), &endPtr, 10));
            ep.host.ipv4 = conn.ip;
            ep.host.ipv6 = conn.ipv6;
            ep.port = conn.port;
            ep.type = tgcalls::EndpointType::UdpRelay;
            const std::vector<uint8_t> tag = DecodeBase64(conn.peerTagBase64);
            const size_t copyLen = std::min<size_t>(tag.size(), sizeof(ep.peerTag));
            if (copyLen > 0) {
                std::memcpy(ep.peerTag, tag.data(), copyLen);
            }
            outEndpoints.push_back(ep);
        }
        return true;
    }

    char Peek() const {
        return pos_ < src_.size() ? src_[pos_] : '\0';
    }

    void SkipWs() {
        while (pos_ < src_.size() && std::isspace(static_cast<unsigned char>(src_[pos_]))) {
            ++pos_;
        }
    }

    bool Consume(char expected) {
        if (pos_ < src_.size() && src_[pos_] == expected) {
            ++pos_;
            return true;
        }
        return false;
    }

    bool ParseString(std::string& out) {
        if (!Consume('"')) return false;
        out.clear();
        while (pos_ < src_.size()) {
            const char c = src_[pos_++];
            if (c == '"') return true;
            if (c == '\\') {
                if (pos_ >= src_.size()) return false;
                const char esc = src_[pos_++];
                switch (esc) {
                    case '"': out.push_back('"'); break;
                    case '\\': out.push_back('\\'); break;
                    case '/': out.push_back('/'); break;
                    case 'b': out.push_back('\b'); break;
                    case 'f': out.push_back('\f'); break;
                    case 'n': out.push_back('\n'); break;
                    case 'r': out.push_back('\r'); break;
                    case 't': out.push_back('\t'); break;
                    case 'u': {
                        if (pos_ + 4 > src_.size()) return false;
                        uint32_t code = 0;
                        for (int i = 0; i < 4; ++i) {
                            const char h = src_[pos_++];
                            code <<= 4;
                            if (h >= '0' && h <= '9') code |= static_cast<uint32_t>(h - '0');
                            else if (h >= 'a' && h <= 'f') code |= static_cast<uint32_t>(h - 'a' + 10);
                            else if (h >= 'A' && h <= 'F') code |= static_cast<uint32_t>(h - 'A' + 10);
                            else return false;
                        }
                        out.push_back(code <= 0x7F ? static_cast<char>(code) : '?');
                        break;
                    }
                    default:
                        return false;
                }
            } else {
                out.push_back(c);
            }
        }
        return false;
    }

    bool ParseInt64(int64_t& out) {
        SkipWs();
        const size_t start = pos_;
        if (pos_ < src_.size() && src_[pos_] == '-') ++pos_;
        if (pos_ >= src_.size() || !std::isdigit(static_cast<unsigned char>(src_[pos_]))) {
            return false;
        }
        while (pos_ < src_.size() && std::isdigit(static_cast<unsigned char>(src_[pos_]))) {
            ++pos_;
        }
        const std::string token = src_.substr(start, pos_ - start);
        char* endPtr = nullptr;
        out = static_cast<int64_t>(std::strtoll(token.c_str(), &endPtr, 10));
        return endPtr != token.c_str();
    }

    bool ParseBool(bool& out) {
        if (src_.compare(pos_, 4, "true") == 0) { pos_ += 4; out = true; return true; }
        if (src_.compare(pos_, 5, "false") == 0) { pos_ += 5; out = false; return true; }
        return false;
    }

    bool SkipValue() {
        SkipWs();
        const char c = Peek();
        if (c == '"') {
            std::string dummy;
            return ParseString(dummy);
        }
        if (c == '{' || c == '[') {
            const char openC = c;
            const char closeC = (c == '{') ? '}' : ']';
            int depth = 0;
            while (pos_ < src_.size()) {
                const char ch = src_[pos_];
                if (ch == '"') {
                    std::string dummy;
                    if (!ParseString(dummy)) return false;
                    continue;
                }
                ++pos_;
                if (ch == openC) ++depth;
                else if (ch == closeC) {
                    --depth;
                    if (depth == 0) return true;
                }
            }
            return false;
        }
        if (src_.compare(pos_, 4, "true") == 0) { pos_ += 4; return true; }
        if (src_.compare(pos_, 5, "false") == 0) { pos_ += 5; return true; }
        if (src_.compare(pos_, 4, "null") == 0) { pos_ += 4; return true; }
        const size_t start = pos_;
        while (pos_ < src_.size()) {
            const char ch = src_[pos_];
            if (ch == ',' || ch == '}' || ch == ']' || std::isspace(static_cast<unsigned char>(ch))) {
                break;
            }
            ++pos_;
        }
        return pos_ > start;
    }

    const std::string& src_;
    size_t pos_ = 0;
    uint8_t nextRtcServerId_ = 1;
};

// ---------------------------------------------------------------------------
// Active call session state
// ---------------------------------------------------------------------------
std::mutex g_stateMutex;
std::unique_ptr<tgcalls::Instance> g_instance;
std::shared_ptr<ListenerRef> g_listener;
std::string g_activeCallId;
std::string g_selectedVersion;
std::string g_cameraFacing = "user";
std::atomic<uint64_t> g_callGeneration{0};

std::string JoinVersions(const std::vector<std::string>& versions) {
    std::string out;
    for (size_t i = 0; i < versions.size(); ++i) {
        if (i > 0) out += ", ";
        out += versions[i];
    }
    return out;
}

std::string SelectBestVersion(const std::string& requested) {
    const std::vector<std::string> available = tgcalls::Meta::Versions();
    if (available.empty()) {
        return requested;
    }
    if (!requested.empty() &&
        std::find(available.begin(), available.end(), requested) != available.end()) {
        return requested;
    }
    auto parseMajor = [](const std::string& v) -> int {
        return std::atoi(v.c_str());
    };
    std::string best = available.front();
    int bestMajor = parseMajor(best);
    for (const auto& candidate : available) {
        const int candMajor = parseMajor(candidate);
        if (candMajor > bestMajor || (candMajor == bestMajor && candidate > best)) {
            best = candidate;
            bestMajor = candMajor;
        }
    }
    return best;
}

std::string MapState(tgcalls::State state) {
    switch (state) {
        case tgcalls::State::WaitInit:
        case tgcalls::State::WaitInitAck:
            return "connecting";
        case tgcalls::State::Established:
            return "established";
        case tgcalls::State::Reconnecting:
            return "reconnecting";
        case tgcalls::State::Failed:
            return "failed";
    }
    return "connecting";
}

std::string MapAudioState(tgcalls::AudioState state) {
    return state == tgcalls::AudioState::Muted ? "muted" : "active";
}

std::string MapVideoState(tgcalls::VideoState state) {
    switch (state) {
        case tgcalls::VideoState::Inactive:
            return "inactive";
        case tgcalls::VideoState::Paused:
            return "paused";
        case tgcalls::VideoState::Active:
            return "active";
    }
    return "inactive";
}

tgcalls::DataSaving MapDataSaving(const std::string& mode) {
    if (mode == "always") return tgcalls::DataSaving::Always;
    if (mode == "roaming" || mode == "mobile") return tgcalls::DataSaving::Mobile;
    return tgcalls::DataSaving::Never;
}

std::string BuildFailureDetail(const std::string& selectedVersion) {
    std::string lastErr;
    {
        std::lock_guard<std::mutex> lock(g_stateMutex);
        if (g_instance) {
            lastErr = g_instance->getLastError();
        }
    }
    if (lastErr.empty()) {
        lastErr = GetLastDiagnosticHint();
    }
    if (!lastErr.empty()) {
        return "tgcalls v" + selectedVersion + ": " + lastErr;
    }
    return "tgcalls v" + selectedVersion + ": соединение сброшено (проверьте протокол/сеть)";
}

void StopCurrentInstanceLocked(const std::string& reason) {
    g_callGeneration.fetch_add(1, std::memory_order_acq_rel);
    if (g_instance) {
        auto oldInstance = std::move(g_instance);
        LUNA_LOGI("Stopping tgcalls instance (%s)", reason.c_str());
        oldInstance->stop([](tgcalls::FinalState) {});
    }
    g_listener.reset();
    g_activeCallId.clear();
    g_selectedVersion.clear();
}

// ---------------------------------------------------------------------------
// JNI native entry points bound to LunaTgCallsEngine via RegisterNatives
// ---------------------------------------------------------------------------
jstring NativeGetVersion(JNIEnv* env, jclass) {
    EnsureTgCallsRegistered();
    const std::vector<std::string> versions = tgcalls::Meta::Versions();
    if (versions.empty()) {
        return Utf8ToJString(env, "");
    }
    return Utf8ToJString(env, SelectBestVersion(versions.front()));
}

jboolean NativeStartCall(
    JNIEnv* env,
    jclass,
    jstring jCallId,
    jboolean jIsOutgoing,
    jbyteArray jAuthKey,
    jint jLayer,
    jstring jVersion,
    jstring jConnectionsJson,
    jboolean jIsVideo,
    jboolean jEnableP2p,
    jint jMaxBitrateKbps,
    jstring jDataSaving,
    jstring jCustomParametersJson,
    jobject jListener
) {
    EnsureTgCallsRegistered();
    ClearDiagnosticLogs();

    const std::string callId = JStringToUtf8(env, jCallId);
    const std::string requestedVersion = JStringToUtf8(env, jVersion);
    const std::string connectionsJson = JStringToUtf8(env, jConnectionsJson);
    const std::string dataSavingStr = JStringToUtf8(env, jDataSaving);
    const std::string customParams = JStringToUtf8(env, jCustomParametersJson);

    if (callId.empty() || !jAuthKey || !jListener) {
        return JNI_FALSE;
    }

    auto listenerRef = ListenerRef::Create(env, jListener);
    if (!listenerRef) {
        return JNI_FALSE;
    }

    const jsize keyLen = env->GetArrayLength(jAuthKey);
    if (keyLen != tgcalls::EncryptionKey::kSize) {
        const std::string msg =
            "Неверная длина auth_key: " + std::to_string(keyLen) + " (ожидалось 256 байт)";
        LUNA_LOGE("%s", msg.c_str());
        listenerRef->EmitError(callId, "invalid_auth_key", msg);
        return JNI_FALSE;
    }

    auto keyBytes = std::make_shared<std::array<uint8_t, tgcalls::EncryptionKey::kSize>>();
    env->GetByteArrayRegion(
        jAuthKey,
        0,
        tgcalls::EncryptionKey::kSize,
        reinterpret_cast<jbyte*>(keyBytes->data())
    );
    if (env->ExceptionCheck()) {
        env->ExceptionClear();
        listenerRef->EmitError(callId, "jni_key_copy_failed", "Ошибка чтения ключа шифрования в JNI");
        return JNI_FALSE;
    }

    std::vector<tgcalls::Endpoint> endpoints;
    std::vector<tgcalls::RtcServer> rtcServers;
    MiniJsonParser parser(connectionsJson);
    if (!connectionsJson.empty() && !parser.ParseConnections(endpoints, rtcServers)) {
        LUNA_LOGW("Failed to parse connectionsJson; continuing with empty connection list");
        listenerRef->EmitError(
            callId,
            "connections_parse_warning",
            "Ошибка разбора списка серверов (connectionsJson)"
        );
    }

    const size_t endpointCount = endpoints.size();
    const size_t rtcServerCount = rtcServers.size();

    const std::vector<std::string> availableVersions = tgcalls::Meta::Versions();
    const std::string selectedVersion = SelectBestVersion(requestedVersion);
    const uint64_t generation = g_callGeneration.fetch_add(1, std::memory_order_acq_rel) + 1;

    if (availableVersions.empty()) {
        const std::string msg = "В libluna_tgcalls.so не зарегистрировано ни одной версии протокола tgcalls";
        LUNA_LOGE("%s", msg.c_str());
        listenerRef->EmitError(callId, "no_registered_versions", msg);
        return JNI_FALSE;
    }

    if (!requestedVersion.empty() && selectedVersion != requestedVersion) {
        const std::string msg =
            "Запрошена версия " + requestedVersion + ", выбрана совместимая " + selectedVersion +
            " (доступны: " + JoinVersions(availableVersions) + ")";
        LUNA_LOGW("%s", msg.c_str());
        listenerRef->EmitError(callId, "version_fallback", msg);
    }

    tgcalls::Config config;
    config.initializationTimeout = 20.0;
    config.receiveTimeout = 20.0;
    config.dataSaving = MapDataSaving(dataSavingStr);
    config.enableP2P = (jEnableP2p == JNI_TRUE);
    config.allowTCP = true;
    config.enableStunMarking = true;
    config.enableAEC = true;
    config.enableNS = true;
    config.enableAGC = true;
    config.enableCallUpgrade = false;
    config.enableVolumeControl = true;
    config.maxApiLayer = jLayer > 0 ? static_cast<int>(jLayer) : tgcalls::Meta::MaxLayer();
    config.enableHighBitrateVideo = (jMaxBitrateKbps <= 0 || jMaxBitrateKbps >= 700);
    ApplyLegacyProtocolVersion(config, selectedVersion);
    ApplyCustomParameters(config, customParams);

    tgcalls::Descriptor descriptor{
        .encryptionKey = tgcalls::EncryptionKey(std::move(keyBytes), jIsOutgoing == JNI_TRUE),
    };
    ApplyDescriptorVersion(descriptor, selectedVersion);
    descriptor.config = std::move(config);
    descriptor.endpoints = std::move(endpoints);
    descriptor.rtcServers = std::move(rtcServers);
    ApplyDescriptorNetworkType(descriptor, tgcalls::NetworkType::Unknown);
    descriptor.stateUpdated = [callId, generation, selectedVersion, listenerRef](tgcalls::State state) {
        if (g_callGeneration.load(std::memory_order_acquire) != generation) return;
        std::string detail;
        if (state == tgcalls::State::Failed) {
            detail = BuildFailureDetail(selectedVersion);
            LUNA_LOGE("tgcalls failed: %s", detail.c_str());
            listenerRef->EmitError(callId, "call_failed", detail);
        }
        listenerRef->EmitStateChanged(callId, MapState(state), detail);
    };
    descriptor.signalBarsUpdated = [callId, generation, listenerRef](int bars) {
        if (g_callGeneration.load(std::memory_order_acquire) != generation) return;
        listenerRef->EmitSignalBars(callId, std::max(1, std::min(4, bars)));
    };
    descriptor.remoteMediaStateUpdated =
        [callId, generation, listenerRef](tgcalls::AudioState audio, tgcalls::VideoState video) {
            if (g_callGeneration.load(std::memory_order_acquire) != generation) return;
            listenerRef->EmitRemoteMediaState(callId, MapAudioState(audio), MapVideoState(video));
        };
    descriptor.signalingDataEmitted =
        [callId, generation, listenerRef](const std::vector<uint8_t>& data) {
            if (g_callGeneration.load(std::memory_order_acquire) != generation) return;
            listenerRef->EmitSignalingData(callId, data);
        };

    std::lock_guard<std::mutex> lock(g_stateMutex);
    if (g_instance) {
        auto prev = std::move(g_instance);
        prev->stop([](tgcalls::FinalState) {});
    }

    auto instance = tgcalls::Meta::Create(selectedVersion, std::move(descriptor));
    if (!instance) {
        const std::string hint = GetLastDiagnosticHint();
        const std::string msg =
            "tgcalls::Meta::Create вернул null для v" + selectedVersion +
            " (доступны: " + JoinVersions(availableVersions) + ")" +
            (hint.empty() ? "" : " — " + hint);
        LUNA_LOGE("%s", msg.c_str());
        listenerRef->EmitError(callId, "unsupported_version", msg);
        return JNI_FALSE;
    }

    g_instance = std::move(instance);
    g_listener = listenerRef;
    g_activeCallId = callId;
    g_selectedVersion = selectedVersion;
    g_cameraFacing = "user";

    if (jIsVideo == JNI_TRUE) {
        LUNA_LOGW("Video call requested before Android camera capturer is attached");
        listenerRef->EmitError(
            callId,
            "video_capture_unavailable",
            "Видеопоток камеры пока не подключён в этой сборке libluna_tgcalls.so (аудио работает)"
        );
    }

    LUNA_LOGI("Started tgcalls session callId=%s version=%s outgoing=%d endpoints=%zu rtcServers=%zu",
        callId.c_str(), selectedVersion.c_str(), jIsOutgoing == JNI_TRUE ? 1 : 0,
        endpointCount, rtcServerCount);
    return JNI_TRUE;
}

void NativeReceiveSignalingData(JNIEnv* env, jclass, jstring jCallId, jbyteArray jData) {
    if (!jCallId || !jData) return;
    const std::string callId = JStringToUtf8(env, jCallId);
    const jsize len = env->GetArrayLength(jData);
    if (len <= 0) return;

    std::vector<uint8_t> bytes(static_cast<size_t>(len));
    env->GetByteArrayRegion(jData, 0, len, reinterpret_cast<jbyte*>(bytes.data()));
    if (env->ExceptionCheck()) {
        env->ExceptionClear();
        return;
    }

    std::lock_guard<std::mutex> lock(g_stateMutex);
    if (!g_instance || g_activeCallId != callId) return;
    g_instance->receiveSignalingData(bytes);
}

void NativeSetMuted(JNIEnv*, jclass, jboolean jMuted) {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    if (!g_instance) return;
    g_instance->setMuteMicrophone(jMuted == JNI_TRUE);
}

void NativeSetVideoEnabled(JNIEnv*, jclass, jboolean jEnabled) {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    if (!g_instance) return;
    if (jEnabled != JNI_TRUE) {
        g_instance->setVideoCapture(nullptr);
    } else if (g_listener && !g_activeCallId.empty()) {
        g_listener->EmitError(
            g_activeCallId,
            "video_capture_unavailable",
            "Камера Android в tgcalls требует подключения SurfaceTextureHelper"
        );
    }
}

jstring NativeSwitchCamera(JNIEnv* env, jclass) {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    g_cameraFacing = (g_cameraFacing == "user") ? "environment" : "user";
    return Utf8ToJString(env, g_cameraFacing);
}

void NativeSetScreenShare(JNIEnv*, jclass, jboolean jEnabled) {
    std::lock_guard<std::mutex> lock(g_stateMutex);
    if (!g_instance) return;
    if (jEnabled != JNI_TRUE) {
        g_instance->setVideoCapture(nullptr);
    } else if (g_listener && !g_activeCallId.empty()) {
        g_listener->EmitError(
            g_activeCallId,
            "screen_capture_unavailable",
            "Трансляция экрана через tgcalls требует подключения MediaProjection sink"
        );
    }
}

void NativeStopCall(JNIEnv* env, jclass, jstring jCallId, jstring jReason) {
    const std::string callId = JStringToUtf8(env, jCallId);
    const std::string reason = JStringToUtf8(env, jReason);
    std::lock_guard<std::mutex> lock(g_stateMutex);
    if (!callId.empty() && !g_activeCallId.empty() && g_activeCallId != callId) {
        return;
    }
    StopCurrentInstanceLocked(reason.empty() ? "hangup" : reason);
}

const JNINativeMethod kNativeMethods[] = {
    {"nativeGetVersion", "()Ljava/lang/String;", reinterpret_cast<void*>(NativeGetVersion)},
    {
        "nativeStartCall",
        "(Ljava/lang/String;Z[BILjava/lang/String;Ljava/lang/String;ZZILjava/lang/String;Ljava/lang/String;L" LUNA_JNI_CLASS_NAME "$CallEventListener;)Z",
        reinterpret_cast<void*>(NativeStartCall)
    },
    {"nativeReceiveSignalingData", "(Ljava/lang/String;[B)V", reinterpret_cast<void*>(NativeReceiveSignalingData)},
    {"nativeSetMuted", "(Z)V", reinterpret_cast<void*>(NativeSetMuted)},
    {"nativeSetVideoEnabled", "(Z)V", reinterpret_cast<void*>(NativeSetVideoEnabled)},
    {"nativeSwitchCamera", "()Ljava/lang/String;", reinterpret_cast<void*>(NativeSwitchCamera)},
    {"nativeSetScreenShare", "(Z)V", reinterpret_cast<void*>(NativeSetScreenShare)},
    {"nativeStopCall", "(Ljava/lang/String;Ljava/lang/String;)V", reinterpret_cast<void*>(NativeStopCall)},
};

}  // namespace

extern "C" JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
    g_javaVm = vm;
    JNIEnv* env = nullptr;
    if (vm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) != JNI_OK || !env) {
        return JNI_ERR;
    }

    jclass cls = env->FindClass(LUNA_JNI_CLASS_NAME);
    if (!cls) {
        LUNA_LOGE("Could not find JNI class: %s", LUNA_JNI_CLASS_NAME);
        ClearPendingException(env);
        return JNI_ERR;
    }

    const jint rc = env->RegisterNatives(
        cls,
        kNativeMethods,
        static_cast<jint>(sizeof(kNativeMethods) / sizeof(kNativeMethods[0]))
    );
    env->DeleteLocalRef(cls);

    if (rc != JNI_OK) {
        LUNA_LOGE("RegisterNatives failed for %s (rc=%d)", LUNA_JNI_CLASS_NAME, rc);
        ClearPendingException(env);
        return JNI_ERR;
    }

    LUNA_LOGI("Registered %s native methods successfully", LUNA_JNI_CLASS_NAME);
    return JNI_VERSION_1_6;
}
