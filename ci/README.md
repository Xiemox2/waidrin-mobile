# CI (GitHub Actions)

El workflow está activo en [`.github/workflows/android.yml`](../.github/workflows/android.yml). Compila el APK: typecheck, prueba del motor, `expo prebuild` y `gradlew assembleRelease`. Si el push es un tag `v*`, también publica un prerelease.

Los artefactos del APK quedan en la pestaña Actions de cada corrida. Para una clave de firma propia, agrega estos secretos al repo: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` y `ANDROID_KEY_PASSWORD`. Sin ellos, el APK se firma con la clave *debug* estándar de React Native.
