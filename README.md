# Waidrin Mobile

**Juego de rol con IA para Android, basado en el motor [Waidrin](https://github.com/p-e-w/waidrin).**
Hecho con React Native + Expo. En español y en inglés desde el inicio.

> Roadmap creado por Xiemox2 (y detallado con Grok). Toda la aplicación fue compilada y desarrollada por Hern, un Grok Bot, para Xiemox2.

Estado: **Fase 0 (v0.1.0)**, versión de prueba temprana.

[English below](#english)

---

## Qué es

Waidrin es un motor de rol hecho por Philipp Emanuel Weidmann. Usa una máquina de estados tipada y validada, y generación con restricciones (esquemas JSON) para crear el mundo, los lugares y los personajes conforme avanza la historia, y no pierde la pista de ninguno. En cada turno eliges una de 3 acciones sugeridas o escribes la tuya.

Waidrin Mobile lleva ese motor a Android con una interfaz nativa y **varias formas de generar la historia**.

## Fase 0: qué incluye

| Función | Estado |
|---|---|
| Motor de Waidrin (máquina de estados, prompts, esquemas, contexto con resúmenes de escena) | ✅ Adaptado a React Native en `packages/engine` |
| Flujo de juego: bienvenida → conexión → género → personaje → escenario → historia | ✅ |
| Narración en streaming, token por token | ✅ (API y LAN vía `expo/fetch`, y en el teléfono) |
| **API (nube)**: cualquier API compatible con OpenAI (URL base, clave, modelo) | ✅ |
| **Servidor LAN**: llama.cpp server, KoboldCpp u otro compatible con OpenAI | ✅ (HTTP sin TLS permitido para la red local) |
| **En el teléfono**: llama.cpp vía [llama.rn](https://github.com/mybigday/llama.rn) con modelos GGUF (descarga por URL o importación) | ⚠️ Experimental: probado en el emulador con SmolLM2-360M (partida completa); falta probarlo en el Nubia |
| Clave de API cifrada con `expo-secure-store` (Android Keystore) | ✅ |
| Español / inglés (español si el teléfono está en español), con idioma de la app e idioma de la historia por separado | ✅ |
| Partida guardada automáticamente | ✅ (AsyncStorage) |
| APK compilado sin EAS (`expo prebuild` + Gradle), localmente y con un workflow de GitHub Actions | ✅ (workflow activo en [`.github/workflows/android.yml`](.github/workflows/android.yml)) |

**Arquitectura híbrida:** todos los motores implementan la misma interfaz `Backend` de Waidrin.
- **Cliente puro:** API en la nube o servidor en tu red local. La app solo hace peticiones HTTP.
- **Embebido:** llama.cpp corre dentro de la app. Un *registro de runtimes* (`src/backends/device/registry.ts`) permite agregar otros después (otra compilación de llama.cpp, QNN/Hexagon, etc.).

**llama.cpp actualizable:** la versión de llama.cpp es la que trae el paquete `llama.rn`. Para actualizarla se cambia la versión en `package.json` y GitHub Actions compila un APK nuevo. La versión exacta se ve en *Ajustes → Motor de IA → En el teléfono*.

### Lo que todavía no hace

- El modo "en el teléfono" no se ha probado en un dispositivo real, solo en el emulador. Úsalo como experimento (la NPU Hexagon va detrás de un interruptor). Los modelos muy pequeños tienden a ignorar el idioma español.
- Solo está el género fantasía, igual que en el Waidrin original.
- Faltan las imágenes de personajes/lugares y el sistema de plugins de Waidrin.
- Memoria de 3 capas, lorebook, character cards, imágenes, TTS, exportar partidas y lo demás del roadmap llegan en las fases siguientes.

## Cómo probarla

1. Descarga el APK de [Releases](https://github.com/Xiemox2/waidrin-mobile/releases) (o de los artefactos de Actions) e instálalo. Es arm64-v8a, para teléfonos Android modernos.
2. Toca **Empezar aventura** y elige un motor en la pantalla **Conexión**:
   - **API (nube):** URL base, por ejemplo `https://openrouter.ai/api/v1` o `https://api.openai.com/v1`, tu clave y el modelo. "Probar conexión" lista los modelos disponibles.
   - **Servidor LAN:** en la PC o en otro teléfono, en la misma Wi-Fi:
     - llama.cpp: `llama-server -m modelo.gguf --host 0.0.0.0 --port 8080 -c 16384` → `http://IP-DE-LA-PC:8080/v1`
     - KoboldCpp: puerto 5001 → `http://IP-DE-LA-PC:5001/v1`
   - **En el teléfono:** pega la URL de un `.gguf` (por ejemplo de Hugging Face, con `/resolve/main/`) o importa el archivo. Empieza con un modelo pequeño (de 1 a 4 B, Q4_K_M) y un contexto de 8192.
3. Toca **Siguiente**. La app comprueba que el motor soporte salida JSON y empieza a generar el mundo.

**Salida estructurada:** Waidrin necesita JSON válido. Si tu API no soporta `json_schema`, cámbialo en *Avanzado → Salida estructurada* a "Objeto JSON" o "Solo con el prompt". La app tolera bloques de código y las etiquetas `<think>`.

## Estructura

```
packages/engine/      Motor de Waidrin adaptado (AGPL-3.0, atribución original)
  src/                schemas, state, engine, prompts, context, backend
  test/flow.test.ts   prueba de punta a punta con un servidor SSE falso
src/
  backends/           http.ts (API/LAN), device/ (llama.rn + registro de runtimes)
  screens/            Wizard, Chat, BackendSettings, Settings, About
  i18n/               es.ts, en.ts
  settings/           ajustes (AsyncStorage) y claves (SecureStore)
plugins/              plugin de Expo para firmar el APK de release
.github/workflows/android.yml  workflow de GitHub Actions (prebuild + gradle assembleRelease)
```

Para agregar las fases siguientes: la memoria y el lorebook se conectan en `prompts.ts`/`context.ts` (como el resumen de escenas actual), los nuevos tipos de evento van en `schemas.ts`, y los runtimes nuevos en `src/backends/device/registry.ts`.

## Compilar

```bash
npm ci
npm run typecheck && npm run test:engine
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease   # requiere JDK 17 y Android SDK 36
```

**Firma:** si no configuras secretos, el APK se firma con la clave *debug* estándar de React Native, así que cada versión se instala encima de la anterior. Para una clave propia, agrega estos secretos al repo: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` y `ANDROID_KEY_PASSWORD`. Ojo: al cambiar de clave hay que desinstalar la versión anterior.

## Licencia y créditos

- **Waidrin**: Copyright © 2025 Philipp Emanuel Weidmann y colaboradores (`context.ts`: bubbltaco). GNU AGPL v3 o posterior. <https://github.com/p-e-w/waidrin> (commit `1171787`).
- **Waidrin Mobile**: obra derivada, también bajo **GNU AGPL v3 o posterior** (ver [LICENSE](LICENSE) y [NOTICE.md](NOTICE.md)). Los archivos modificados lo indican en su cabecera.
- **llama.rn** (MIT) y **llama.cpp** (MIT).
- Roadmap creado por Xiemox2 (y detallado con Grok). Toda la aplicación fue compilada y desarrollada por Hern, un Grok Bot, para Xiemox2.

---

<a id="english"></a>
## English

**Waidrin Mobile** is an Android AI role-playing game built on the [Waidrin](https://github.com/p-e-w/waidrin) engine, made with React Native + Expo. It ships in Spanish and English.

> Roadmap created by Xiemox2 (and detailed with Grok). The whole app was built and developed by Hern, a Grok Bot, for Xiemox2.

**Phase 0 (v0.1.0) includes:**
- The Waidrin engine (state machine, prompts, schemas, scene-summary context), vendored and adapted in `packages/engine`.
- The full game flow, with streaming narration.
- **Dual inference** behind Waidrin's `Backend` interface:
  - any **OpenAI-compatible API**;
  - a **LAN server** (llama.cpp server, KoboldCpp, any OpenAI-compatible server);
  - **on-device llama.cpp** through llama.rn (experimental, behind a runtime registry so other runtimes can be added).
- The API key is stored in `expo-secure-store`.
- ES/EN UI, using Spanish when the device language is Spanish, plus a separate story-language setting.
- A GitHub Actions workflow that builds a release APK with `expo prebuild` + `gradlew assembleRelease`, without EAS.

**How Waidrin was incorporated:** Waidrin is a Next.js web app, so a GitHub fork of it would not give a usable mobile structure. Its headless engine (`lib/`) was vendored into `packages/engine` with every copyright header kept. The React Native–specific changes are noted at the top of each file: no `openai` SDK, a pluggable streaming fetch, an injectable storage, a story language, step IDs for translation, and a choice of structured-output mode. The whole project stays under AGPL-3.0-or-later.

**Testing:** install the APK from Releases. Then go to **Start adventure → Connection** and set up a backend. For a LAN llama.cpp server, run `llama-server -m model.gguf --host 0.0.0.0 --port 8080` and use `http://PC-IP:8080/v1`.

**License:** GNU AGPL v3 or later. Original Waidrin © 2025 Philipp Emanuel Weidmann and contributors.
