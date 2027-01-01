#include <jni.h>
#include <android/log.h>
#include <string>

extern "C"
JNIEXPORT jstring JNICALL
Java_com_axygin_generated_MainActivity_helloFromCpp(JNIEnv* env, jobject) {
    __android_log_print(ANDROID_LOG_INFO, "AxyginCpp", "helloFromCpp chamado");
    std::string msg = "olá do C++ NDK (CMake)";
    return env->NewStringUTF(msg.c_str());
}
