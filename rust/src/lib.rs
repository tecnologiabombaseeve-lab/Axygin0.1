use jni::objects::{JClass, JObject, JString};
use jni::sys::jstring;
use jni::JNIEnv;
use std::ffi::CString;
use std::os::raw::c_char;

#[link(name = "android")]
#[link(name = "log")]
#[link(name = "aaudio")]
extern "C" {
    fn __android_log_print(prio: i32, tag: *const c_char, fmt: *const c_char, ...) -> i32;
}

fn log_info(msg: &str) {
    let tag = CString::new("AxyginRust").unwrap();
    let fmt = CString::new("%s").unwrap();
    let cmsg = CString::new(msg).unwrap();
    unsafe {
        __android_log_print(4, tag.as_ptr(), fmt.as_ptr(), cmsg.as_ptr());
    }
}

#[no_mangle]
pub extern "system" fn Java_com_axygin_generated_MainActivity_helloFromRust<'local>(
    mut env: JNIEnv<'local>,
    _this: JObject<'local>,
) -> jstring {
    let msg = "olá do Rust JNI via cargo-ndk (libandroid/liblog/libaaudio API 26+)";
    log_info(msg);
    let output = env
        .new_string(msg)
        .expect("Couldn't create java string!")
        .into_raw();
    output
}
