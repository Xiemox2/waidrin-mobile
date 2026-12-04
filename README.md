# Waidrin Mobile

**Juego de rol con IA para Android, basado en el motor [Waidrin](https://github.com/p-e-w/waidrin).**
Hecho con React Native + Expo. En español y en inglés desde el inicio.

> Roadmap creado por Xiemox2 (y detallado con Grok). Toda la aplicación fue compilada y desarrollada por Hern, un Grok Bot, para Xiemox2.

Estado: **v0.3.0** (Fase 2 + modo Chat / Agente), versión de prueba temprana. Novedades en [CHANGELOG.md](CHANGELOG.md).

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
| Partida guardada automáticamente | ✅ (desde la Fase 2: varias partidas en *Mis partidas*) |
| APK compilado sin EAS (`expo prebuild` + Gradle), localmente y con un workflow de GitHub Actions | ✅ (workflow activo en [`.github/workflows/android.yml`](.github/workflows/android.yml)) |

**Arquitectura híbrida:** todos los motores implementan la misma interfaz `Backend` de Waidrin.
- **Cliente puro:** API en la nube o servidor en tu red local. La app solo hace peticiones HTTP.
- **Embebido:** llama.cpp corre dentro de la app. Un *registro de runtimes* (`src/backends/device/registry.ts`) permite agregar otros después (otra compilación de llama.cpp, QNN/Hexagon, etc.).

**llama.cpp actualizable:** la versión de llama.cpp es la que trae el paquete `llama.rn`. Para actualizarla se cambia la versión en `package.json` y GitHub Actions compila un APK nuevo. La versión exacta se ve en *Ajustes → Motor de IA → En el teléfono*.

## v0.3.0: cards en lote y modo Chat / Agente

### Cards sin género/raza y en lote (☰ → Personajes)
- Ya no hay selector de género ni raza para las cards. Internamente el motor de Waidrin solo acepta hombre/mujer y humano/elfo/enano, así que la app pone **«humano» siempre** y el género se deduce de la card si es obvio (pronombres she/her, ella… frente a he/him, él…), si no, «hombre» por defecto. **Ese valor no se le manda al modelo**: para un personaje de card el modelo solo ve la descripción de la card, así que si la card es de una elfa, una dragona o un robot, eso es lo que manda.
- **Importar varias cards** (selección múltiple en el selector de archivos; unas 20 a la vez es cómodo, sin límite fijo) o **una carpeta completa** (permiso de carpeta de Android, SAF: importa todos los `.json` y `.png`). Se procesan de una en una con progreso, y al final sale un resumen: importadas, duplicadas omitidas (mismo nombre + descripción, también contra las que ya están en la partida) y fallidas con el motivo.

### Modo Chat / Agente (☰ → Chat / Agente)
- Chat libre, **aparte del juego**, con una Character Card (de la partida actual o importada para el chat; su saludo `first_mes` abre el chat) o sin card (asistente). Usa el mismo motor elegido en Ajustes: **API, LAN o en el teléfono**.
- Cada chat se guarda como las partidas (carpeta privada `chats/`): crear, abrir, renombrar, borrar (con confirmación). En ⚙ dentro del chat: tu nombre, instrucciones extra, activar/desactivar el agente y borrar mensajes.
- **Agente con herramientas** (tool calling): API/LAN usan `tools`/`tool_calls` de OpenAI (con streaming); en el teléfono, llama.rn pasa las herramientas por la plantilla Jinja del modelo. Si el servidor o el modelo no las soporta, hay un **respaldo JSON** (cada respuesta es un JSON con esquema: llamar herramienta o responder). Modo Auto / Nativo / JSON y máximo de llamadas por mensaje en ☰ → Herramientas. Las llamadas se ven en el chat (🔧, toca para ver argumentos y resultado).
- **Herramientas instalables aparte** (☰ → Herramientas): desde archivo, desde URL o desde los ejemplos incluidos; interruptor por herramienta; ver parámetros y código; desinstalar. Formato documentado en [`tools/README.md`](tools/README.md): un manifiesto JSON (nombre, descripción, parámetros en JSON Schema) con implementación **HTTP** (plantilla de petición) o **JavaScript** (función pequeña). Sin código nativo.
- **Confirmación** antes de ejecutar cualquier herramienta que use internet (se puede desactivar).
- Ejemplos en [`tools/`](tools/): calculadora, fecha/hora, leer una página web y resumen de Wikipedia.

### Límites honestos de la v0.3.0
- Las herramientas JavaScript **no son un sandbox de seguridad real**: se les ocultan `fetch`, `require`, `globalThis`, temporizadores y los puentes nativos, pero un código malicioso podría salir. Por eso las JS importadas empiezan desactivadas y la app muestra su código. Las de ejemplo vienen activadas al instalarlas.
- En el teléfono, el tool calling nativo depende de que la plantilla del modelo soporte herramientas (Qwen 2.5/3, Llama 3.1+, Mistral, Hermes…). Con modelos pequeños u OLMoE suele ir mejor el modo **JSON**. Los modelos de 1-3 B usan las herramientas con poca fiabilidad.
- El chat recorta el historial antiguo para caber en el contexto (no hay memoria a largo plazo en el modo chat todavía; esa memoria es del juego).
- No se probó en un teléfono real ni en el emulador (sin KVM en la máquina de compilación); está cubierto con pruebas unitarias (agente con un servidor falso, manifiestos, importación en lote) y la compilación de CI.

## Fase 2: memoria, lorebook y cards (v0.2.0)

Todo se guarda **con cada partida**. Se abre desde el menú ☰.

| Función | Dónde | Cómo funciona |
|---|---|---|
| **Mis partidas** (completa la Fase 1) | ☰ → Mis partidas | Crear, cargar, renombrar y borrar partidas (borrar pide confirmación). Guardado automático unos segundos después de cada cambio, nunca a mitad de una generación. Cada partida es un archivo JSON en la carpeta privada de la app (`saves/`). La partida de la v0.1 se convierte en «Partida 1». |
| **Memoria de 3 capas** | ☰ → Memoria | **Macro** (largo plazo, por categorías; 5000 tokens), **Reciente** (resumen continuo; 3000) e **Inmediato** (situación actual; 2000). Las tres se pueden ver y editar. Los presupuestos se cambian en Ajustes. Se inyectan en cada prompt principal del motor. |
| **Consolidación** | Automática cada N turnos (N = 20 por defecto, en Ajustes) + botón «Consolidar ahora» | El modelo reescribe las 3 capas a partir de los turnos nuevos, puede **crear categorías nuevas** (quedan registradas en Macro, marcadas «creada por el modelo») y genera **entradas de lorebook**. Lo que se sale del presupuesto de Reciente también pasa al lorebook. Si falla, el turno no se pierde y se reintenta en el siguiente. |
| **Lorebook inteligente** | ☰ → Lorebook | Entradas con título, palabras clave, contenido, **relevancia 0-100**, activa / siempre incluida. Se activan cuando una palabra clave aparece en los últimos eventos o en tu acción (sin importar acentos ni mayúsculas), se ordenan por relevancia + coincidencias y se meten en el prompt hasta llenar su presupuesto (1500 tokens). Las que entraron en el último prompt se marcan en verde. |
| **Character Cards V2/V3** | ☰ → Personajes, y en la pantalla *Personaje* | Importa cards de Tavern/SillyTavern (V1, V2 `chara_card_v2`, V3 `chara_card_v3`) en **JSON o PNG** (chunk `chara` o `ccv3`). Úsala como **protagonista** (se salta la generación del protagonista) o **añádela a la escena como PNJ** durante la historia. Su descripción y su `character_book` van al lorebook. Desde la v0.3.0 **no se pregunta género ni raza**: la descripción de la card manda; el motor usa internamente «humano» y un género automático (ver abajo). Importación **en lote** (selección múltiple o carpeta). |
| **Máquina de estados de Waidrin** | ☰ → Estado / depuración | Estado actual (`welcome → connection → genre → character → scenario → chat`), paso en curso (narrando, comprobando lugar, resumiendo escena, consolidando…), transiciones recientes, datos de la partida y **el texto exacto inyectado** en el último prompt con su reparto de tokens y las entradas activas. |
| **LoRAs de texto** | Ajustes → Motor de IA → En el teléfono | Importa o descarga adaptadores LoRA `.gguf` (carpeta `loras/`), actívalos y ponles escala. Se aplican con `applyLoraAdapters` de llama.rn **sin recargar el modelo**. Deben ser de la misma arquitectura que el modelo. |
| **MoE base** | Ajustes → Motor de IA → En el teléfono | Los modelos Mixture-of-Experts cargan como cualquier GGUF (llama.cpp b10256 soporta qwen3moe, olmoe, granitemoe, qwen2moe, mixtral…). Se exponen `n_cpu_moe` y `use_mmap` de llama.rn, y al cargar se muestra si es MoE (expertos totales / activos, leídos del GGUF). |
| **Resumen automático de escenas** | Al cambiar de lugar | Waidrin ya resume la escena anterior en cada cambio de lugar; ahora ese resumen también entra en la memoria Reciente y crea una entrada de lorebook del lugar (palabras clave: el lugar y los personajes). Se ven en ☰ → Memoria. |

**Presupuestos y contexto:** memoria + lorebook pueden ocupar como máximo el 40 % del contexto de entrada del modelo (configurable). Si los presupuestos no caben (por ejemplo 5000 + 3000 + 2000 + 1500 con 8192 de contexto en el teléfono), se reducen proporcionalmente; los valores reales se ven en Ajustes y en el panel de depuración. Con API o LAN de 32k se usan completos. El conteo de tokens es aproximado (3 caracteres ≈ 1 token, igual que Waidrin).

**Cómo se conecta al motor:** sin reescribir Waidrin. `packages/engine/src/hooks.ts` añade dos ganchos opcionales: `getPromptExtras` (memoria + lorebook dentro de los prompts principales, descontando sus tokens del presupuesto del contexto) y `getProtagonistOverride` (protagonista desde una card). Son cambios pequeños y comentados en `prompts.ts` y `engine.ts`. Sin ganchos, el motor se comporta como el original.

### MoE en el Nubia Z80 Ultra (16 GB)

El archivo completo del modelo tiene que caber en la RAM libre (Android deja unos 10-11 GB). Solo se calculan los expertos activos, así que un MoE corre a la velocidad de un modelo pequeño.

| Modelo | Tamaño aprox. | Comentario |
|---|---|---|
| OLMoE-1B-7B (Q4_K_M) | ~4.2 GB | 1B activos, rápido. Buen primer MoE para probar. |
| Granite 3.x MoE 3B-A800M (Q4_K_M) | ~2 GB | Muy ligero. |
| Qwen1.5-MoE-A2.7B (Q4_K_M) | ~8.8 GB | Justo de memoria. |
| Qwen3-30B-A3B (IQ2_XXS / IQ2_M / IQ3_XXS) | ~8-12 GB | Experimental: la Q4_K_M (~18.6 GB) **no cabe**. Usa contexto 4096-8192. Desactiva el *think* si el modelo lo usa: la app ya filtra `<think>`. |

`n_cpu_moe` solo sirve si descargas capas a GPU/NPU (deja los expertos de las primeras N capas en la CPU). Con CPU sola no cambia nada. Deja `mmap` activado para MoE grandes.

### Lo que todavía no hace

- El modo "en el teléfono" no se ha probado en un dispositivo real, solo en el emulador. Úsalo como experimento (la NPU Hexagon va detrás de un interruptor). Los modelos muy pequeños tienden a ignorar el idioma español.
- Solo está el género fantasía, igual que en el Waidrin original.
- Faltan las imágenes de personajes/lugares y el sistema de plugins de Waidrin.
- Imágenes, voz, chats de grupo, exportar partidas en ZIP y lo demás del roadmap llegan en las fases siguientes.
- Fase 2: la consolidación y las entradas que crea dependen de la calidad del modelo; los modelos de 1-3 B a veces devuelven JSON pobre. Las LoRAs y el MoE grande no se han probado en un teléfono real.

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
  src/                schemas, state, engine, prompts, context, backend, hooks (Fase 2)
  test/flow.test.ts   prueba de punta a punta con un servidor SSE falso
src/
  backends/           http.ts (API/LAN), device/ (llama.rn + LoRAs/MoE + registro de runtimes)
  game/               Fase 2: memory, lorebook, cards, cardBatch, consolidation, saves (lógica pura) + runner, controller, store
  chat/               v0.3: modo Chat / Agente: tools (manifiestos), agent (bucle), transport (OpenAI/llama.rn), prompt, sessions
  screens/            Wizard, Chat, ChatMode, Tools, Saves, Memory, Lorebook, Cards, Debug, BackendSettings, Settings, About
tools/                herramientas de ejemplo para el agente + formato (README.md)
tests/phase2.test.ts  pruebas unitarias de memoria, lorebook, cards, partidas y ganchos del motor
tests/phase3.test.ts  pruebas de cards en lote, manifiestos de herramientas, agente (servidor falso) y chats
  i18n/               es.ts, en.ts
  settings/           ajustes (AsyncStorage) y claves (SecureStore)
plugins/              plugin de Expo para firmar el APK de release
.github/workflows/android.yml  workflow de GitHub Actions (prebuild + gradle assembleRelease)
```

Para agregar las fases siguientes: lo que deba entrar en los prompts va por los ganchos de `hooks.ts`, los nuevos tipos de evento en `schemas.ts`, y los runtimes nuevos en `src/backends/device/registry.ts`.

## Compilar

```bash
npm ci
npm run typecheck && npm run test:engine && npm run test:unit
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

**v0.3.0 adds:**
- **Character Cards without gender/race questions**: the engine only knows male/female and human/elf/dwarf, so card characters always get "human" and a gender inferred from the card (default male). Those values are never sent to the model for card characters; the card's description rules.
- **Bulk card import**: multi-select (≈20 at a time recommended, no hard limit) or a whole folder (Android SAF), one by one with progress, and a summary of imported / duplicates skipped / failed (with reasons).
- **Chat / Agent mode**, separate from the game: free chat with a card (or none) on the same backends (API, LAN, on-device); chats are saved like games. Optional **agent** with tool calling: OpenAI `tools` for API/LAN, llama.rn Jinja tools on device, and a schema-constrained JSON fallback. Tools are installed separately (file, URL or bundled examples) using the format in [`tools/README.md`](tools/README.md) (JSON manifest + HTTP template or small JS function, no native code), switchable per tool, with a confirmation before network tools (configurable). JS tools are **not** a real sandbox; imported ones start disabled.

**Phase 2 (v0.2.0) adds** (everything is stored per save; open it from the ☰ menu):
- **My games**: create, load, rename and delete saves (with confirmation), autosave; each save is a JSON file in the app's private `saves/` folder. The v0.1 game becomes "Game 1".
- **3-layer memory**: Macro (long term, by category, 5000 tokens), Recent (3000) and Immediate (2000), editable on the Memory screen; budgets in Settings.
- **Consolidation** every N turns (default 20) plus a manual button: the model rewrites the layers, may create new categories (registered in Macro) and writes lorebook entries; Recent overflow is also moved to the lorebook.
- **Smart, editable lorebook**: keywords + relevance (0-100), enabled / always-on, accent-insensitive keyword activation over the last events and your action, injected within a budget (1500 tokens).
- **Character Cards V1/V2/V3** (JSON or PNG with `chara`/`ccv3`), used as the protagonist or added to the current scene as an NPC; their `character_book` goes to the lorebook.
- **Waidrin state machine panel**: current state, running step, recent transitions and the exact text injected into the last prompt.
- **Text LoRAs** (GGUF) for the on-device backend via llama.rn `applyLoraAdapters`, with a scale and no model reload.
- **MoE base**: MoE GGUFs load like any model; llama.rn's `n_cpu_moe` and `use_mmap` are exposed, and the expert count is shown after loading. On a 16 GB phone use files ≤ 10-11 GB (OLMoE-1B-7B Q4, Qwen3-30B-A3B only at IQ2/IQ3).
- **Automatic scene summaries** (Waidrin's, on every location change) now also feed Recent memory and a lorebook entry for the place.
- Memory + lore take at most 40% of the model's input context (configurable); larger budgets are scaled down proportionally. Token counts are approximate (3 chars ≈ 1 token).
- The engine is extended only through `packages/engine/src/hooks.ts` (`getPromptExtras`, `getProtagonistOverride`), with small commented patches in `prompts.ts` and `engine.ts`.

**How Waidrin was incorporated:** Waidrin is a Next.js web app, so a GitHub fork of it would not give a usable mobile structure. Its headless engine (`lib/`) was vendored into `packages/engine` with every copyright header kept. The React Native–specific changes are noted at the top of each file: no `openai` SDK, a pluggable streaming fetch, an injectable storage, a story language, step IDs for translation, and a choice of structured-output mode. The whole project stays under AGPL-3.0-or-later.

**Testing:** install the APK from Releases. Then go to **Start adventure → Connection** and set up a backend. For a LAN llama.cpp server, run `llama-server -m model.gguf --host 0.0.0.0 --port 8080` and use `http://PC-IP:8080/v1`.

**License:** GNU AGPL v3 or later. Original Waidrin © 2025 Philipp Emanuel Weidmann and contributors.
