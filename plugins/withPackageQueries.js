// SPDX-License-Identifier: AGPL-3.0-or-later
// Expo config plugin (v0.4.1): Android 11+ package visibility. Adds
//   <queries><package android:name="…"/></queries>
// for the image apps Waidrin Mobile opens (Local Dream, Nightmare Mobile), so it can check
// whether they are installed and launch them (expo-intent-launcher). Same list as
// src/images/apps.ts (IMAGE_APP_PACKAGES).
const { withAndroidManifest } = require("expo/config-plugins");

const DEFAULT_PACKAGES = ["io.github.xororz.localdream", "com.abrah.nightmare"];

module.exports = function withPackageQueries(config, props = {}) {
  const packages = props.packages ?? DEFAULT_PACKAGES;
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!Array.isArray(manifest.queries)) manifest.queries = [];
    if (manifest.queries.length === 0) manifest.queries.push({});
    const q = manifest.queries[0];
    if (!Array.isArray(q.package)) q.package = [];
    for (const name of packages) {
      if (!q.package.some((p) => p.$?.["android:name"] === name)) q.package.push({ $: { "android:name": name } });
    }
    return cfg;
  });
};
module.exports.DEFAULT_PACKAGES = DEFAULT_PACKAGES;
