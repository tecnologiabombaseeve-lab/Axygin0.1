FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    ANDROID_HOME=/opt/android-sdk \
    ANDROID_SDK_ROOT=/opt/android-sdk \
    JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 \
    CARGO_HOME=/root/.cargo \
    RUSTUP_HOME=/root/.rustup \
    PATH=/root/.cargo/bin:/opt/android-sdk/cmdline-tools/latest/bin:/opt/android-sdk/platform-tools:/opt/android-sdk/build-tools/35.0.0:/usr/lib/jvm/java-17-openjdk-amd64/bin:$PATH \
    WORKSPACE_ROOT=/workspace \
    AXYGIN_ANDROID_MIN_SDK=26 \
    AXYGIN_ANDROID_TARGET_SDK=35

RUN apt-get update && apt-get install -y --no-install-recommends \
    openjdk-17-jdk-headless ca-certificates curl git unzip xz-utils zip \
    build-essential cmake ninja-build pkg-config libssl-dev clang lld \
    python3 python3-pip python3-venv \
    nodejs npm bash coreutils findutils ripgrep jq file \
    && rm -rf /var/lib/apt/lists/* \
    && ln -sf /usr/bin/python3 /usr/local/bin/python

ARG CMDLINE_TOOLS_BUILD=13114758
RUN mkdir -p $ANDROID_HOME/cmdline-tools \
    && curl -fsSL -o /tmp/cmdline-tools.zip \
       "https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS_BUILD}_latest.zip" \
    && unzip -q /tmp/cmdline-tools.zip -d $ANDROID_HOME/cmdline-tools \
    && mv $ANDROID_HOME/cmdline-tools/cmdline-tools $ANDROID_HOME/cmdline-tools/latest \
    && rm /tmp/cmdline-tools.zip

RUN yes | sdkmanager --licenses > /dev/null \
    && sdkmanager --install \
       "platform-tools" \
       "platforms;android-35" \
       "build-tools;35.0.0" \
       "ndk;27.0.12077973" > /dev/null

# Gradle 8.7 (sem depender de wrapper jar)
RUN curl -fsSL -o /tmp/gradle.zip https://services.gradle.org/distributions/gradle-8.7-bin.zip \
    && unzip -q /tmp/gradle.zip -d /opt \
    && ln -sf /opt/gradle-8.7/bin/gradle /usr/local/bin/gradle \
    && rm /tmp/gradle.zip

# Rust + targets Android + cargo-ndk
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal \
    && rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android \
    && cargo install cargo-ndk --locked

WORKDIR /workspace
COPY server.mjs /opt/worker/server.mjs
COPY build-apk.sh /opt/worker/build-apk.sh
COPY keystore-service.sh /opt/worker/keystore-service.sh
COPY scripts /opt/worker/scripts
COPY android-template /opt/worker/android-template
RUN chmod +x /opt/worker/*.sh /opt/worker/scripts/*.py /opt/worker/scripts/*.sh 2>/dev/null || true

EXPOSE 7070
CMD ["node", "/opt/worker/server.mjs"]
