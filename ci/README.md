# CI (GitHub Actions)

`android.yml` es el workflow que compila el APK: typecheck, prueba del motor, `expo prebuild` y `gradlew assembleRelease`. Si el push es un tag `v*`, también publica un prerelease.

Para activarlo, cópialo a `.github/workflows/android.yml`. El token que creó este repo no tenía el permiso `workflow` de GitHub, así que no lo pudo subir ahí.

```bash
gh auth refresh -h github.com -s workflow
mkdir -p .github/workflows && git mv ci/android.yml .github/workflows/android.yml
git commit -m "CI: activar workflow de Android" && git push
```
