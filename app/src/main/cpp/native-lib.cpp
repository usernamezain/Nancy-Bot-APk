#include <jni.h>
#include <node.h>
#include <android/log.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <string>

#define LOG_TAG "BotEngineNode"

static JavaVM *gJvm = nullptr;
static jclass gNodeBridgeClass = nullptr;
static jmethodID gOnNativeOutputMethod = nullptr;
static int gPipeFd[2] = {-1, -1};
static int gLogFd = -1;
static pthread_t gStdoutThread;

static const char *signalName(int sig) {
    switch (sig) {
        case SIGSEGV: return "SIGSEGV";
        case SIGABRT: return "SIGABRT";
        case SIGBUS: return "SIGBUS";
        case SIGFPE: return "SIGFPE";
        case SIGILL: return "SIGILL";
        default: return "UNKNOWN";
    }
}

static void writeLogFdRaw(const char *data, size_t len) {
    if (gLogFd >= 0 && data != nullptr && len > 0) {
        ssize_t ignored = write(gLogFd, data, len);
        (void) ignored;
    }
}

static void nativeCrashSignalHandler(int sig) {
    const char *prefix = "\n[NATIVE_FATAL] libnode.so terminated by signal ";
    const char *name = signalName(sig);
    writeLogFdRaw(prefix, strlen(prefix));
    writeLogFdRaw(name, strlen(name));
    writeLogFdRaw("\n", 1);
    _exit(128 + sig);
}

extern "C" JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM *vm, void * /* reserved */) {
    gJvm = vm;
    JNIEnv *env = nullptr;
    if (vm->GetEnv(reinterpret_cast<void **>(&env), JNI_VERSION_1_6) != JNI_OK || env == nullptr) {
        return JNI_VERSION_1_6;
    }
    jclass localClass = env->FindClass("com/example/service/NodeBridge");
    if (localClass != nullptr) {
        gNodeBridgeClass = reinterpret_cast<jclass>(env->NewGlobalRef(localClass));
        gOnNativeOutputMethod = env->GetStaticMethodID(
            gNodeBridgeClass,
            "onNativeOutputBytes",
            "([B)V"
        );
        env->DeleteLocalRef(localClass);
    }
    return JNI_VERSION_1_6;
}

static void emitLineToKotlin(JNIEnv *env, const std::string &line) {
    if (line.empty()) return;
    __android_log_print(ANDROID_LOG_INFO, LOG_TAG, "%s", line.c_str());

    if (gLogFd >= 0) {
        writeLogFdRaw(line.data(), line.size());
        writeLogFdRaw("\n", 1);
    }

    if (env != nullptr && gNodeBridgeClass != nullptr && gOnNativeOutputMethod != nullptr) {
        jsize len = static_cast<jsize>(line.size());
        jbyteArray jBytes = env->NewByteArray(len);
        if (jBytes != nullptr) {
            env->SetByteArrayRegion(
                jBytes,
                0,
                len,
                reinterpret_cast<const jbyte *>(line.data())
            );
            env->CallStaticVoidMethod(gNodeBridgeClass, gOnNativeOutputMethod, jBytes);
            if (env->ExceptionCheck()) {
                env->ExceptionClear();
            }
            env->DeleteLocalRef(jBytes);
        }
    }
}

static void *stdoutReaderLoop(void * /* arg */) {
    JNIEnv *env = nullptr;
    bool attached = false;
    if (gJvm != nullptr) {
        if (gJvm->AttachCurrentThread(&env, nullptr) == JNI_OK) {
            attached = true;
        }
    }

    char buf[2048];
    std::string pending;
    ssize_t bytesRead;
    while ((bytesRead = read(gPipeFd[0], buf, sizeof(buf) - 1)) > 0) {
        buf[bytesRead] = '\0';
        pending.append(buf, static_cast<size_t>(bytesRead));
        size_t pos;
        while ((pos = pending.find('\n')) != std::string::npos) {
            std::string line = pending.substr(0, pos);
            if (!line.empty() && line.back() == '\r') {
                line.pop_back();
            }
            emitLineToKotlin(env, line);
            pending.erase(0, pos + 1);
        }
    }
    if (!pending.empty()) {
        emitLineToKotlin(env, pending);
    }

    if (attached && gJvm != nullptr) {
        gJvm->DetachCurrentThread();
    }
    return nullptr;
}

extern "C" JNIEXPORT void JNICALL
Java_com_example_service_NodeBridge_nativeSetEnv(
    JNIEnv *env,
    jobject /* thiz */,
    jstring key,
    jstring value
) {
    if (key == nullptr || value == nullptr) return;
    const char *k = env->GetStringUTFChars(key, nullptr);
    const char *v = env->GetStringUTFChars(value, nullptr);
    if (k != nullptr && v != nullptr) {
        setenv(k, v, 1);
    }
    if (k != nullptr) env->ReleaseStringUTFChars(key, k);
    if (v != nullptr) env->ReleaseStringUTFChars(value, v);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_example_service_NodeBridge_nativeChdir(
    JNIEnv *env,
    jobject /* thiz */,
    jstring path
) {
    if (path == nullptr) return -1;
    const char *p = env->GetStringUTFChars(path, nullptr);
    if (p == nullptr) return -1;
    int res = chdir(p);
    int err = (res == 0) ? 0 : -errno;
    env->ReleaseStringUTFChars(path, p);
    return static_cast<jint>(err);
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_example_service_NodeBridge_nativeSetLogFile(
    JNIEnv *env,
    jobject /* thiz */,
    jstring path
) {
    if (path == nullptr) return JNI_FALSE;
    const char *p = env->GetStringUTFChars(path, nullptr);
    if (p == nullptr) return JNI_FALSE;
    int newFd = open(p, O_WRONLY | O_CREAT | O_APPEND, 0644);
    env->ReleaseStringUTFChars(path, p);
    if (newFd < 0) {
        return JNI_FALSE;
    }
    if (gLogFd >= 0) {
        close(gLogFd);
    }
    gLogFd = newFd;
    return JNI_TRUE;
}

extern "C" JNIEXPORT void JNICALL
Java_com_example_service_NodeBridge_nativeInstallCrashSignalHandlers(
    JNIEnv * /* env */,
    jobject /* thiz */
) {
    struct sigaction sa {};
    sa.sa_handler = nativeCrashSignalHandler;
    sigemptyset(&sa.sa_mask);
    sa.sa_flags = SA_RESETHAND;
    sigaction(SIGSEGV, &sa, nullptr);
    sigaction(SIGABRT, &sa, nullptr);
    sigaction(SIGBUS, &sa, nullptr);
    sigaction(SIGFPE, &sa, nullptr);
    sigaction(SIGILL, &sa, nullptr);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_example_service_NodeBridge_nativeStartNodeWithArguments(
    JNIEnv *env,
    jobject /* thiz */,
    jobjectArray arguments
) {
    if (arguments == nullptr) return -1;
    jsize argc = env->GetArrayLength(arguments);
    if (argc <= 0) return -1;

    if (gNodeBridgeClass == nullptr) {
        jclass localClass = env->FindClass("com/example/service/NodeBridge");
        if (localClass != nullptr) {
            gNodeBridgeClass = reinterpret_cast<jclass>(env->NewGlobalRef(localClass));
            gOnNativeOutputMethod = env->GetStaticMethodID(
                gNodeBridgeClass,
                "onNativeOutputBytes",
                "([B)V"
            );
            env->DeleteLocalRef(localClass);
        }
    }

    // libuv's uv_setup_args requires argv strings to occupy a contiguous memory block.
    size_t totalBytes = 0;
    for (jsize i = 0; i < argc; i++) {
        auto jArg = reinterpret_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        const char *utf = env->GetStringUTFChars(jArg, nullptr);
        totalBytes += strlen(utf) + 1;
        env->ReleaseStringUTFChars(jArg, utf);
        env->DeleteLocalRef(jArg);
    }

    char *argsBuffer = static_cast<char *>(calloc(totalBytes, sizeof(char)));
    if (argsBuffer == nullptr) return -2;

    auto *argv = new char *[argc];
    char *cursor = argsBuffer;
    for (jsize i = 0; i < argc; i++) {
        auto jArg = reinterpret_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        const char *utf = env->GetStringUTFChars(jArg, nullptr);
        size_t len = strlen(utf);
        memcpy(cursor, utf, len);
        cursor[len] = '\0';
        argv[i] = cursor;
        cursor += len + 1;
        env->ReleaseStringUTFChars(jArg, utf);
        env->DeleteLocalRef(jArg);
    }

    int savedStdout = dup(STDOUT_FILENO);
    int savedStderr = dup(STDERR_FILENO);
    bool pipeStarted = false;
    if (pipe(gPipeFd) == 0) {
        setvbuf(stdout, nullptr, _IONBF, 0);
        setvbuf(stderr, nullptr, _IONBF, 0);
        dup2(gPipeFd[1], STDOUT_FILENO);
        dup2(gPipeFd[1], STDERR_FILENO);
        if (pthread_create(&gStdoutThread, nullptr, stdoutReaderLoop, nullptr) == 0) {
            pipeStarted = true;
        }
    }

    int nodeResult = node::Start(static_cast<int>(argc), argv);

    fflush(stdout);
    fflush(stderr);
    if (savedStdout >= 0) {
        dup2(savedStdout, STDOUT_FILENO);
        close(savedStdout);
    }
    if (savedStderr >= 0) {
        dup2(savedStderr, STDERR_FILENO);
        close(savedStderr);
    }
    if (gPipeFd[1] >= 0) {
        close(gPipeFd[1]);
        gPipeFd[1] = -1;
    }
    if (pipeStarted) {
        pthread_join(gStdoutThread, nullptr);
    }
    if (gPipeFd[0] >= 0) {
        close(gPipeFd[0]);
        gPipeFd[0] = -1;
    }

    delete[] argv;
    free(argsBuffer);
    return static_cast<jint>(nodeResult);
}
