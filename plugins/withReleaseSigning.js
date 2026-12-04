// SPDX-License-Identifier: AGPL-3.0-or-later
// Expo config plugin: sign release builds with a keystore from environment variables
// (WAIDRIN_KEYSTORE_PATH, WAIDRIN_KEYSTORE_PASSWORD, WAIDRIN_KEY_ALIAS, WAIDRIN_KEY_PASSWORD).
// If they are not set, release builds fall back to the standard React Native debug keystore,
// so local and CI builds share one signature and install over each other. No secrets are committed.
const { withAppBuildGradle } = require("expo/config-plugins");

const RELEASE_SIGNING = `
        release {
            if (System.getenv("WAIDRIN_KEYSTORE_PATH")) {
                storeFile file(System.getenv("WAIDRIN_KEYSTORE_PATH"))
                storePassword System.getenv("WAIDRIN_KEYSTORE_PASSWORD")
                keyAlias System.getenv("WAIDRIN_KEY_ALIAS")
                keyPassword System.getenv("WAIDRIN_KEY_PASSWORD") ?: System.getenv("WAIDRIN_KEYSTORE_PASSWORD")
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (src.includes("WAIDRIN_KEYSTORE_PATH")) return cfg;
    // Add a `release` signing config next to the debug one.
    src = src.replace(/signingConfigs\s*\{\s*\n(\s*)debug\s*\{([\s\S]*?)\n\s*\}/, (m) => `${m}${RELEASE_SIGNING}`);
    // Use it for release builds when the env vars exist.
    src = src.replace(
      /(buildTypes\s*\{[\s\S]*?\n\s*release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig (System.getenv("WAIDRIN_KEYSTORE_PATH") ? signingConfigs.release : signingConfigs.debug)`,
    );
    cfg.modResults.contents = src;
    return cfg;
  });
};
