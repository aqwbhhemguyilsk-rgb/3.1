cmake_minimum_required(VERSION 3.22.1)
project(luna_tgcalls LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

set(LUNA_JNI_CLASS_NAME "com/luna/gram/LunaTgCallsEngine" CACHE STRING "JNI internal class name for LunaTgCallsEngine")
set(TGCALLS_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/third_party/tgcalls" CACHE PATH "Path to TelegramMessenger/tgcalls checkout")
set(WEBRTC_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/third_party/libwebrtc" CACHE PATH "Path to prebuilt Android libwebrtc (include/ and libs/<abi>/libwebrtc.a)")
set(CHROMIUM_LIBCXX_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/third_party/chromium_libcxx" CACHE PATH "Path to staged Chromium libc++ (__Cr) headers matching prebuilt libwebrtc.a")
option(LUNA_USE_CHROMIUM_LIBCXX "Compile against Chromium's custom libc++ (std::__Cr) bundled inside crow-misia/libwebrtc-bin" OFF)

# Auto-enable Chromium libc++ headers if present alongside the project
if (NOT LUNA_USE_CHROMIUM_LIBCXX AND EXISTS "${CHROMIUM_LIBCXX_ROOT}/libcxx/include/vector")
    set(LUNA_USE_CHROMIUM_LIBCXX ON)
endif()

if (NOT EXISTS "${TGCALLS_ROOT}/tgcalls/Instance.h")
    message(FATAL_ERROR
        "tgcalls sources not found at '${TGCALLS_ROOT}'. "
        "Clone TelegramMessenger/tgcalls (branch android-m159) there, or supply prebuilt libluna_tgcalls.so via TGCALLS_PREBUILT_SO_URL."
    )
endif()

set(WEBRTC_LIB "${WEBRTC_ROOT}/libs/${ANDROID_ABI}/libwebrtc.a")
if (NOT EXISTS "${WEBRTC_LIB}")
    message(FATAL_ERROR
        "Prebuilt libwebrtc.a not found at '${WEBRTC_LIB}'. "
        "Provide an Android prebuilt libwebrtc archive (WEBRTC_ANDROID_PREBUILT_URL) matching ABI '${ANDROID_ABI}'."
    )
endif()

# When prebuilt libwebrtc.a uses Chromium's custom libc++ (std::__Cr) AND bundles
# libc++/libc++abi/libunwind objects, compile with -nostdinc++ and link with -nostdlib++
# against the exact Chromium libc++ headers instead of NDK's incompatible std::__ndk1.
set(LUNA_CXX_STDLIB_FLAGS "")
set(LUNA_CXX_STDLIB_DEFS "")
set(LUNA_CXX_STDLIB_INCLUDES "")
set(LUNA_CXX_STDLIB_LINK_FLAGS "")

if (LUNA_USE_CHROMIUM_LIBCXX)
    if (NOT EXISTS "${CHROMIUM_LIBCXX_ROOT}/libcxx/include/vector" OR
        NOT EXISTS "${CHROMIUM_LIBCXX_ROOT}/libcxxabi/include/cxxabi.h" OR
        NOT EXISTS "${CHROMIUM_LIBCXX_ROOT}/config/__config_site")
        message(FATAL_ERROR
            "LUNA_USE_CHROMIUM_LIBCXX=ON but Chromium libc++ headers are incomplete at '${CHROMIUM_LIBCXX_ROOT}'."
        )
    endif()
    message(STATUS "LunaTgCalls: Using Chromium libc++ (std::__Cr) headers from ${CHROMIUM_LIBCXX_ROOT}")
    set(LUNA_CXX_STDLIB_FLAGS "-nostdinc++")
    set(LUNA_CXX_STDLIB_DEFS
        _LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_EXTENSIVE
        _LIBCPP_DISABLE_AVAILABILITY
        _LIBCPP_OVERRIDABLE_FUNC_VIS=__attribute__\(\(__visibility__\(\"default\"\)\)\)
        LIBCXX_BUILDING_LIBCXXABI
    )
    set(LUNA_CXX_STDLIB_INCLUDES
        "${CHROMIUM_LIBCXX_ROOT}/config"
        "${CHROMIUM_LIBCXX_ROOT}/libcxx/include"
        "${CHROMIUM_LIBCXX_ROOT}/libcxxabi/include"
    )
    set(LUNA_CXX_STDLIB_LINK_FLAGS "-nostdlib++")
else()
    message(STATUS "LunaTgCalls: Using Android NDK STL (${ANDROID_STL})")
endif()

# Collect real tgcalls C++ implementation sources (excluding tests, WASM, AV1, desktop capturer, group, and platform-specific shims)
file(GLOB_RECURSE TGCALLS_SOURCES
    "${TGCALLS_ROOT}/tgcalls/*.cpp"
)
list(FILTER TGCALLS_SOURCES EXCLUDE REGEX ".*Test\\.cpp$")
list(FILTER TGCALLS_SOURCES EXCLUDE REGEX ".*/Fake.*\\.cpp$")
list(FILTER TGCALLS_SOURCES EXCLUDE REGEX ".*/platform/.*")
list(FILTER TGCALLS_SOURCES EXCLUDE REGEX ".*/v2wasm/.*")
list(FILTER TGCALLS_SOURCES EXCLUDE REGEX ".*/av1/.*")
list(FILTER TGCALLS_SOURCES EXCLUDE REGEX ".*/desktop_capturer/.*")
list(FILTER TGCALLS_SOURCES EXCLUDE REGEX ".*/group/.*")
list(FILTER TGCALLS_SOURCES EXCLUDE REGEX ".*/v2_4_0_0/.*")

# Prebuilt libwebrtc static import
add_library(webrtc STATIC IMPORTED)
set_target_properties(webrtc PROPERTIES
    IMPORTED_LOCATION "${WEBRTC_LIB}"
)

add_library(tgcalls STATIC ${TGCALLS_SOURCES})
target_include_directories(tgcalls
    PUBLIC
        "${TGCALLS_ROOT}"
        "${TGCALLS_ROOT}/tgcalls"
        "${WEBRTC_ROOT}/include"
        "${WEBRTC_ROOT}/include/third_party/abseil-cpp"
        "${WEBRTC_ROOT}/include/third_party/boringssl/src/include"
        "${WEBRTC_ROOT}/include/third_party/libyuv/include"
)
if (LUNA_CXX_STDLIB_INCLUDES)
    foreach(inc_dir ${LUNA_CXX_STDLIB_INCLUDES})
        target_compile_options(tgcalls PUBLIC "-isystem${inc_dir}")
    endforeach()
endif()
target_compile_definitions(tgcalls
    PUBLIC
        WEBRTC_ANDROID
        WEBRTC_POSIX
        WEBRTC_LINUX
        RTC_DISABLE_TRACE_EVENTS
        ABSL_ALLOCATOR_NOTHROW=1
        OPENSSL_IS_BORINGSSL
        TGCALLS_ENABLE_AV1=0
        ${LUNA_CXX_STDLIB_DEFS}
)
target_compile_options(tgcalls
    PRIVATE
        ${LUNA_CXX_STDLIB_FLAGS}
        -fvisibility=hidden
        -fPIC
        -Wno-unused-parameter
        -Wno-deprecated-declarations
        -Wno-missing-field-initializers
)

add_library(luna_tgcalls SHARED
    "${CMAKE_CURRENT_SOURCE_DIR}/luna_tgcalls_jni.cpp"
)

target_include_directories(luna_tgcalls
    PRIVATE
        "${TGCALLS_ROOT}"
        "${TGCALLS_ROOT}/tgcalls"
        "${WEBRTC_ROOT}/include"
        "${WEBRTC_ROOT}/include/third_party/abseil-cpp"
        "${WEBRTC_ROOT}/include/third_party/boringssl/src/include"
        "${WEBRTC_ROOT}/include/third_party/libyuv/include"
)

if (LUNA_CXX_STDLIB_INCLUDES)
    foreach(inc_dir ${LUNA_CXX_STDLIB_INCLUDES})
        target_compile_options(luna_tgcalls PRIVATE "-isystem${inc_dir}")
    endforeach()
endif()

target_compile_definitions(luna_tgcalls
    PRIVATE
        "LUNA_JNI_CLASS_NAME=\"${LUNA_JNI_CLASS_NAME}\""
        WEBRTC_ANDROID
        WEBRTC_POSIX
        WEBRTC_LINUX
        OPENSSL_IS_BORINGSSL
        TGCALLS_ENABLE_AV1=0
        LUNA_TGCALLS_PROVIDE_PLATFORM_INTERFACE=1
        ${LUNA_CXX_STDLIB_DEFS}
)

if (EXISTS "${TGCALLS_ROOT}/tgcalls/InstanceImpl.cpp")
    target_compile_definitions(luna_tgcalls PRIVATE LUNA_TGCALLS_HAS_V1=1)
endif()

if (EXISTS "${TGCALLS_ROOT}/tgcalls/v2/InstanceV2Impl.cpp")
    target_compile_definitions(luna_tgcalls PRIVATE LUNA_TGCALLS_HAS_V2=1)
endif()

if (EXISTS "${TGCALLS_ROOT}/tgcalls/v2/InstanceV2ReferenceImpl.cpp")
    target_compile_definitions(luna_tgcalls PRIVATE LUNA_TGCALLS_HAS_V2_REF=1)
endif()

if (EXISTS "${TGCALLS_ROOT}/tgcalls/v2/InstanceV2CompatImpl.cpp")
    target_compile_definitions(luna_tgcalls PRIVATE LUNA_TGCALLS_HAS_V2_COMPAT=1)
endif()

target_compile_options(luna_tgcalls
    PRIVATE
        ${LUNA_CXX_STDLIB_FLAGS}
        -Wall
        -Wextra
        -Wno-missing-field-initializers
        -fvisibility=hidden
        -fPIC
)

# Force whole-archive linkage so WebRTC/tgcalls static registrations and libc++ (__Cr)
# runtime objects inside libwebrtc.a aren't stripped, while hiding all non-JNI symbols.
target_link_options(luna_tgcalls
    PRIVATE
        ${LUNA_CXX_STDLIB_LINK_FLAGS}
        -Wl,--exclude-libs,ALL
)

target_link_libraries(luna_tgcalls
    PRIVATE
        -Wl,--whole-archive
        tgcalls
        webrtc
        -Wl,--no-whole-archive
        c
        m
        dl
        log
        z
        android
        OpenSLES
        EGL
        GLESv2
)
