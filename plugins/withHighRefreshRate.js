// Config plugin: ask Android for the highest refresh rate the screen supports (90 / 120 Hz).
// Some makers (Xiaomi, Infinix, ...) keep apps at 60 Hz unless the app asks, so animations looked less smooth
// than on the same phone's system UI. Only the refresh rate changes: the mode keeps the current resolution.
// Applied at `expo prebuild` (CI), so it ships with the next native build; nothing changes for JS / OTA updates.
const { withMainActivity } = require('expo/config-plugins');

const MARK = '// ZYX: highest refresh rate';
const CODE = `
    ${MARK}
    try {
      @Suppress("DEPRECATION")
      val display = windowManager.defaultDisplay
      val current = display.mode
      val best = display.supportedModes
        .filter { it.physicalWidth == current.physicalWidth && it.physicalHeight == current.physicalHeight }
        .maxByOrNull { it.refreshRate }
      if (best != null && best.modeId != current.modeId) {
        val attrs = window.attributes
        attrs.preferredDisplayModeId = best.modeId
        window.attributes = attrs
      }
    } catch (e: Throwable) {}
`;

module.exports = function withHighRefreshRate(config) {
  return withMainActivity(config, (cfg) => {
    const m = cfg.modResults;
    if (m.language !== 'kt') {
      console.warn('[withHighRefreshRate] MainActivity is not Kotlin, skipped');
      return cfg;
    }
    if (m.contents.includes(MARK)) return cfg;
    // insert right after super.onCreate(...) inside onCreate
    const re = /(override fun onCreate\([^)]*\)\s*\{[\s\S]*?super\.onCreate\([^)]*\)\s*\n)/;
    if (!re.test(m.contents)) {
      console.warn('[withHighRefreshRate] onCreate / super.onCreate not found in MainActivity, skipped');
      return cfg;
    }
    m.contents = m.contents.replace(re, (s) => s + CODE);
    return cfg;
  });
};
