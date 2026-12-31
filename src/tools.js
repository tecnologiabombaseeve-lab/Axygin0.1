export const AVAILABLE_TOOLS = [
  {
    type: "function",
    function: {
      name: "run_shell_command",
      description: "Executa bash no sandbox. Use para build, gradle, cargo, python, checagens, etc.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string" },
          cwd: { type: "string", default: "." },
          timeout_ms: { type: "integer", default: 300000 }
        },
        required: ["command"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "run_python_tool",
      description: "Executa script Python no sandbox com sync de venv/pip se necessário.",
      parameters: {
        type: "object",
        properties: {
          script_path: { type: "string" },
          args: { type: "array", items: { type: "string" }, default: [] },
          install: { type: "array", items: { type: "string" }, default: [] },
          cwd: { type: "string", default: "." },
          timeout_ms: { type: "integer", default: 180000 }
        },
        required: ["script_path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "run_rust_build",
      description: "Compila crate Rust no sandbox; se rust_module=true gera .so JNI via cargo-ndk para Android.",
      parameters: {
        type: "object",
        properties: {
          cwd: { type: "string", default: "." },
          rust_module: { type: "boolean", default: false },
          release: { type: "boolean", default: true },
          output_jni_dir: { type: "string", default: "app/src/main/jniLibs" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Cria/sobrescreve arquivo no workspace.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, content: { type: "string" }, mode: { type: "string", default: "644" } },
        required: ["path", "content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Lê arquivo do workspace.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, max_chars: { type: "integer", default: 20000 } },
        required: ["path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_directory",
      description: "Lista arquivos/diretórios no workspace.",
      parameters: {
        type: "object",
        properties: { path: { type: "string", default: "." }, depth: { type: "integer", default: 2 } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "init_android_project",
      description: "Inicializa projeto Android multi-linguagem (Kotlin + Rust JNI + C++ + Python/Chaquopy + Shell).",
      parameters: {
        type: "object",
        properties: {
          app_name: { type: "string" },
          package_name: { type: "string" },
          language: { type: "string", enum: ["kotlin", "java", "rust", "python"], default: "kotlin" },
          include_ndk: { type: "boolean", default: true },
          include_rust: { type: "boolean", default: true },
          include_python: { type: "boolean", default: true }
        },
        required: ["app_name", "package_name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "build_android_apk",
      description: "Compila APK (Kotlin/Java + Rust NDK + C++ + Python Chaquopy) no worker.",
      parameters: {
        type: "object",
        properties: {
          project_dir: { type: "string" },
          variant: { type: "string", enum: ["debug", "release"], default: "release" },
          rust_module: { type: "boolean", default: true },
          clean: { type: "boolean", default: false }
        },
        required: ["project_dir"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "sign_android_apk",
      description: "Gera .jks exclusiva (keytool) e assina com apksigner/jarsigner; retorna links.",
      parameters: {
        type: "object",
        properties: {
          apk_path: { type: "string" },
          alias: { type: "string", default: "axygin-release" },
          user_id: { type: "string" }
        },
        required: ["apk_path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "create_artifact_link",
      description: "Gera link temporário assinado para baixar artefato.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          filename: { type: "string" },
          ttl_sec: { type: "integer", default: 3600 }
        },
        required: ["path"]
      }
    }
  }
];
