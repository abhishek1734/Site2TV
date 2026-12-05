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

COPY server/ ./server/
COPY web/ ./web/
COPY --from=android-builder /build/android-template/app/build/outputs/apk/release/app-release-unsigned.apk ./server/template/template.apk

WORKDIR /app/server
EXPOSE 3000
CMD ["node", "src/index.js"]
