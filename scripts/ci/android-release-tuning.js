// CI: Android release build tuning. Runs AFTER `expo prebuild --platform android` (like android-signing.js).
//  1. ABI splits: one build gives two APKs, app-arm64-v8a-release.apk (almost every phone) and
//     app-armeabi-v7a-release.apk (old 32-bit phones), instead of one APK carrying every chip's native code.
//     The emulator-only x86_64 code is no longer shipped (it was 45.6 MB of the 116 MB APK, 30/11/2026).
//  2. R8 keep rules: R8 (code shrinking) used to be off because it removed an expo-modules method and the app
//     crashed on launch ("Cannot find native module 'ExpoSQLite'"). The native modules below are looked up by
//     name / reflection, so they are kept whole; everything else (Kotlin, AndroidX, unused library code) shrinks.
const fs = require('fs');
const path = require('path');

const app = path.join('android', 'app');

// ---- 1. ABI splits ----
const gradleFile = path.join(app, 'build.gradle');
let g = fs.readFileSync(gradleFile, 'utf8');
if (!g.includes('// ZYX abi splits')) {
  const splits = `
    // ZYX abi splits
    splits {
        abi {
            enable true
            reset()
            include 'arm64-v8a', 'armeabi-v7a'
            universalApk false
        }
    }
`;
  const m = g.match(/\nandroid\s*\{\n/);
  if (!m) throw new Error('build.gradle: android { block not found');
  g = g.replace(m[0], m[0] + splits);
  fs.writeFileSync(gradleFile, g);
  console.log('ABI splits: arm64-v8a + armeabi-v7a');
}

// ---- 2. R8 keep rules ----
const rulesFile = path.join(app, 'proguard-rules.pro');
const rules = `
# ---- ZYX keep rules (scripts/ci/android-release-tuning.js) ----
# Expo modules are found by name at runtime (ExpoSQLite went missing with R8 on, 2026)
-keep class expo.modules.** { *; }
-keep class host.exp.exponent.** { *; }
# React Native core and the native libraries this app uses (JSI / TurboModules / reflection)
-keep class com.facebook.react.** { *; }
-keep class com.facebook.hermes.** { *; }
-keep class com.facebook.jni.** { *; }
-keep class com.swmansion.** { *; }
-keep class com.reactnative.skia.** { *; }
-keep class org.reactnative.maskedview.** { *; }
-keep class com.reactnativecommunity.** { *; }
-keep class com.th3rdwave.safeareacontext.** { *; }
-keep class com.horcrux.svg.** { *; }
-keep class fr.greweb.reactnativeviewshot.** { *; }
-keep class io.sentry.** { *; }
-keep class androidx.media3.** { *; }
-dontwarn io.sentry.**
-dontwarn com.facebook.**
`;
const old = fs.existsSync(rulesFile) ? fs.readFileSync(rulesFile, 'utf8') : '';
if (!old.includes('ZYX keep rules')) {
  fs.writeFileSync(rulesFile, old + rules);
  console.log('R8 keep rules added');
}
