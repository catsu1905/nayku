// CI: give every native build its own, ever-increasing build number (Android versionCode, iOS CFBundleVersion).
// Before this, every build had build number 1, so the app could not tell an old install from a new one.
// The number is the workflow run number, so it grows with each build on both channels (beta and stable).
// The app reads it back with expo-application (Application.nativeBuildVersion) for the lock switch (app_gate).
const fs = require('fs');
const n = parseInt(process.env.GITHUB_RUN_NUMBER || '', 10);
if (!Number.isInteger(n) || n < 1) throw new Error('GITHUB_RUN_NUMBER is missing or not a positive integer');
const j = JSON.parse(fs.readFileSync('app.json', 'utf8'));
j.expo.android.versionCode = n;
j.expo.ios.buildNumber = String(n);
fs.writeFileSync('app.json', JSON.stringify(j, null, 2) + '\n');
console.log(`Build number: ${n}`);
