# Stage 1: Compile the Android TV template APK once
FROM eclipse-temurin:17-jdk-jammy AS android-builder

ENV ANDROID_HOME=/opt/android-sdk
ENV PATH="${PATH}:${ANDROID_HOME}/cmdline-tools/latest/bin:${ANDROID_HOME}/platform-tools:/opt/gradle/gradle-8.10.2/bin"

RUN apt-get update && apt-get install -y --no-install-recommends curl unzip ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p ${ANDROID_HOME}/cmdline-tools \
    && curl -fsSL https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip -o /tmp/cmdline.zip \
    && unzip -q /tmp/cmdline.zip -d ${ANDROID_HOME}/cmdline-tools \
    && mv ${ANDROID_HOME}/cmdline-tools/cmdline-tools ${ANDROID_HOME}/cmdline-tools/latest \
    && rm /tmp/cmdline.zip

RUN yes | sdkmanager --licenses >/dev/null \
    && sdkmanager "platforms;android-35" "build-tools;35.0.0"

RUN curl -fsSL https://services.gradle.org/distributions/gradle-8.10.2-bin.zip -o /tmp/gradle.zip \
    && mkdir -p /opt/gradle \
    && unzip -q /tmp/gradle.zip -d /opt/gradle \
    && rm /tmp/gradle.zip

WORKDIR /build/android-template
COPY android-template/ .
RUN gradle assembleRelease --no-daemon

# Stage 2: Lightweight Node.js + Java + apktool runtime for 1-2s APK patching
FROM node:20-bookworm-slim

ENV ANDROID_BUILD_TOOLS=/opt/android-build-tools
ENV PATH="${PATH}:${ANDROID_BUILD_TOOLS}"
ENV PORT=3000
ENV JAVA_TOOL_OPTIONS="-Xmx160m -XX:+UseSerialGC"

RUN apt-get update && apt-get install -y --no-install-recommends \
    openjdk-17-jre-headless \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install apktool
RUN mkdir -p /opt/apktool \
    && curl -fsSL https://github.com/iBotPeaches/Apktool/releases/download/v2.10.0/apktool_2.10.0.jar -o /opt/apktool/apktool.jar \
    && printf '#!/bin/sh\nexec java -jar /opt/apktool/apktool.jar "$@"\n' > /usr/local/bin/apktool \
    && chmod +x /usr/local/bin/apktool

# Copy zipalign and apksigner from Stage 1
COPY --from=android-builder /opt/android-sdk/build-tools/35.0.0 /opt/android-build-tools

WORKDIR /app
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev

ENV MALLOC_ARENA_MAX=2
ENV UV_THREADPOOL_SIZE=2
ENV VIPS_CONCURRENCY=1
ENV XDG_DATA_HOME=/app/server/xdg
ENV JAVA_TOOL_OPTIONS="-Xmx96m -XX:ActiveProcessorCount=1 -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xss256k"

COPY server/ ./server/
COPY web/ ./web/
COPY --from=android-builder /build/android-template/app/build/outputs/apk/release/app-release-unsigned.apk ./server/template/template.apk

# Pre-decode template.apk at build time and grant non-root (UID 1000) write access for HF Spaces
RUN mkdir -p /app/server/work/builds /app/server/xdg \
    && apktool d -f -s /app/server/template/template.apk -o /app/server/work/decoded-template \
    && node -e "const fs=require('fs'); const s=fs.statSync('/app/server/template/template.apk'); fs.writeFileSync('/app/server/work/decoded-meta.json', JSON.stringify({signature: s.size + ':' + s.mtimeMs}));" \
    && chmod -R a+rwX /app/server/work /app/server/xdg

WORKDIR /app/server
EXPOSE 3000
CMD ["node", "src/index.js"]
