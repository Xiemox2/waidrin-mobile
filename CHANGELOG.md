# Changelog

Roadmap creado por Xiemox2 (y detallado con Grok). Toda la aplicación fue compilada y desarrollada por Hern, un Grok Bot, para Xiemox2.

## v0.5.1 — avatar controlado por el modelo y herramientas con advertencia

### Nuevo
- **Avatar controlado por el modelo en tiempo real**: el modelo escribe etiquetas ocultas dentro de su texto, por ejemplo `[expr:happy]`, `[expr:Nombre=angry]`, `[anim:nod]`, `[anim:Nombre=jump]`. La app las lee mientras llega el texto (también si una etiqueta llega partida entre dos trozos), las oculta del texto visible y cambia la expresión o lanza el gesto al instante. Gestos: `nod`, `shake`, `jump`, `tremble`, `bow`, `lean`.
- **Animación 2D** sobre el sprite (Animated nativo de React Native): fundido suave entre expresiones, respiración en reposo, movimiento de «hablar» mientras llega el texto, parpadeo (solo si el pack tiene un sprite `blink` / `eyes_closed`) y los gestos.
- Se le dice al modelo qué expresiones ofrece el pack de sprites de cada personaje (novela visual: los personajes del lugar; Chat / Agente: el personaje del chat). Si el modelo no escribe etiquetas, se usa el clasificador por palabras clave de siempre.
- **Novela visual**: la página sigue al texto mientras se escribe; los gestos se reproducen al mostrarse la página. **Chat / Agente**: avatar animado arriba (toca para plegarlo) y la expresión del mensaje en su avatar pequeño.
- Opción para desactivarlo (☰ → Novela visual → Avatar controlado por el modelo): sin etiquetas en el prompt, solo el clasificador. Otra opción apaga las animaciones.
- Interfaz `AvatarRenderer` (`src/avatar/renderer.ts`) lista para Live2D / 3D en el futuro; **no está implementado**.
- Las etiquetas no se ven en el texto, ni se leen en voz alta, ni van a la memoria, a la búsqueda de historia, a la memoria vectorial ni al historial de los chats de grupo.

### Cambiado
- **Herramientas con advertencia, al crear**: el interruptor «herramientas en modo juego» y el del agente de Chat / Agente se eligen al crear la partida (primera pantalla del asistente) o el chat, con un valor por defecto en Ajustes. Activarlas muestra siempre una advertencia (las herramientas importadas pueden ejecutar código y hacer peticiones de red; instala solo las de confianza; cada turno hace peticiones extra al modelo) que hay que confirmar. Desactivarlas es inmediato.
- En la partida ya creada, el cambio sigue disponible en ☰ → Memoria vectorial / herramientas, pero **siempre con la misma advertencia**. Las partidas de la v0.5.0, las importadas y las sincronizadas empiezan con las herramientas desactivadas; un valor por defecto activado sin pasar por la advertencia se desactiva.
- Pruebas nuevas (`tests/v051.test.ts`): etiquetas en streaming (partidas en cualquier punto), páginas de la novela visual, instrucciones y puerta de las herramientas.

### Límites
- No probado en un teléfono: las animaciones y su fluidez son lo más delicado. El parpadeo es un fotograma «ojos cerrados» sobre el sprite, no una animación de párpados. Un chat creado antes (v0.5.0) con el agente activado conserva esa elección. El modelo puede ignorar las etiquetas o usar expresiones que el pack no tiene (se usa la más parecida).

## v0.5.0 — Fase 4 (memoria vectorial, World Info, novela visual, editor de cards, sincronización LAN)

### Nuevo
- **Memoria vectorial (RAG)**: embeddings en el teléfono (llama.rn, modelo GGUF descargable o importado; se descarga de la RAM tras usarse si quieres y antes de abrir Local Dream / Nightmare) o por `/v1/embeddings`. Recupera fragmentos de la historia, el lorebook y la memoria Macro antes de cada turno dentro de un presupuesto. Índice incremental por partida (`vectors/<id>.json`), incluido en el ZIP como `vectors.json`.
- **World Info avanzado**: regex, claves secundarias (Y/NO), recursión con límite, probabilidad, sticky/cooldown, posición antes/después/al final (gancho nuevo `getPromptSuffix`), grupos con peso. Importar/exportar World Info de SillyTavern; las cards conservan esos campos.
- **Herramientas en modo juego** (interruptor): paso de consulta antes de cada narración con `search_story_memory` y `lookup_lorebook` (y tus herramientas, opcional); las integradas también en Chat / Agente.
- **Novela visual**: fondo por lugar, sprite con expresión según la emoción (clasificador es/en), cuadro de diálogo; packs de sprites ZIP/carpeta; fondos y avatares por partida.
- **Avatares**: la card PNG queda como avatar o eliges una imagen; en Personajes, Chat / Agente y la novela visual.
- **Editor de Character Cards**: todos los campos V2/V3, lorebook y avatar; exportar JSON V2, JSON V3 y PNG (chara + ccv3).
- **Sincronización LAN** (experimental): servidor en un teléfono con código de emparejamiento y token, solo red local; comparar, enviar/recibir partidas (ZIP con imágenes y vectores) y resolver conflictos; fusionar cards y lorebook.
- El menú ☰ ahora se desplaza. Pruebas nuevas (`tests/v05.test.ts`).

### Límites
- No probado en un teléfono. La sincronización usa un módulo nativo antiguo (`react-native-tcp-socket`) por la capa de compatibilidad; sin HTTPS; no sincroniza chats ni ajustes. La emoción la decide un clasificador por palabras clave (el LLM queda pendiente).

## v0.4.1 — Nightmare Mobile y orquestación de imágenes

### Nuevo
- **Nightmare Mobile** como motor de imágenes: su API local (puerto 8820, token, capa Automatic1111). Checkpoint y progreso; sin LoRAs `<lora:>` ni hires fix.
- **Orquestación automática** con Local Dream / Nightmare en el mismo teléfono: libera el modelo de texto (llama.rn), abre la app si su servidor no responde, espera con tiempo límite, genera, intenta volver y recarga el modelo (siguiente turno o al momento). Opciones en ☰ → Imágenes.
- Local Dream **modo host** (opcional): elegir y cargar el modelo desde Waidrin (`/models`, `/select`, `/status` en el puerto 8808).
- `<queries>` de Android 11+ para `io.github.xororz.localdream` y `com.abrah.nightmare` (plugin de Expo).
- Errores claros: app no instalada (con su página oficial de descarga), servidor sin respuesta, fallo al cargar el modelo, fallo al recargar el modelo de texto.
- Pruebas con simulaciones (`tests/v041.test.ts`).

### Límites
- Ninguna de las dos apps tiene un intent para arrancar su servidor o cargar un modelo; volver a Waidrin depende de Android. No probado en el teléfono.

## v0.4.0 — Fase 3 (imágenes, grupos, voz, estilo, ramas, ZIP)

### Arreglado
- Protagonista generado por la IA: se quitaron los botones de género y raza. Se usa «humano» y el modelo elige el género.

### Nuevo
- **Imágenes** con motor intercambiable: Local Dream (servidor HTTP, NPU), WebUI A1111/Forge (modelo, LoRAs, escalador hires fix) y API de imágenes compatible con OpenAI. Imágenes automáticas de lugares/personajes nuevos (interruptor) o a mano; se guardan con la partida.
- **Chats de grupo** en el modo Chat / Agente: varias cards; turnos rotativos, todos, por mención o manual.
- **Voz**: TTS del sistema o servidor HTTP (Kokoro-FastAPI); dictado con el reconocedor del sistema o un servidor Whisper.
- **Estilo de narración por partida** (gancho `getNarrationStyle`).
- **Ramas / viaje en el tiempo**: puntos de control por turno, volver atrás creando una rama, árbol de ramas.
- **Exportar/importar partidas en ZIP** con JSON internos e imágenes; opciones al importar y Reemplazar / Renombrar / Exportar y reemplazar si ya existe.
- **Ajustes detallados**: samplers por motor, máximo de puntos de control, carpeta de exportación; **punto rojo** en opciones que el motor no usa.
- Pruebas unitarias nuevas (`tests/v04.test.ts`).

### Límites
- Sin Stable Diffusion dentro de la app (licencias de Local Dream/QNN); la opción «En el dispositivo» está reservada.
- Sin Kokoro/sherpa-onnx dentro de la app; sin ComfyUI; `vectors.json` vacío hasta la Fase 4.
- No probado en un teléfono real.

## v0.3.0 — Cards en lote y modo Chat / Agente

### Arreglado
- Character Cards: se quitó el selector de género/raza (al importar, como protagonista y como PNJ). El motor usa «humano» siempre y un género automático deducido de la card (o «hombre» por defecto); para personajes de card ese valor no se manda al modelo, manda la descripción de la card.

### Nuevo
- **Importar cards en lote**: selección múltiple o una carpeta completa (SAF), de una en una con progreso; resumen con importadas, duplicadas omitidas y fallidas con el motivo.
- **Modo Chat / Agente** (☰ → Chat / Agente), aparte del juego: chat libre con una card o sin card, con la API, el servidor LAN o el modelo del teléfono. Los chats se guardan (`chats/`), se renombran y se borran.
- **Agente con herramientas**: tool calling nativo (OpenAI `tools` en API/LAN, plantilla Jinja de llama.rn en el teléfono) con respaldo JSON; máximo de llamadas por mensaje configurable.
- **Herramientas** (☰ → Herramientas): importar desde archivo o URL, ejemplos incluidos, activar/desactivar, ver código, desinstalar. Confirmación antes de usar internet (configurable). Formato en `tools/README.md`; ejemplos en `tools/` (calculadora, fecha/hora, leer página web, Wikipedia).
- Pruebas unitarias nuevas (`tests/phase3.test.ts`): importación en lote, manifiestos, bucle del agente con un servidor SSE falso, respaldo JSON, chats.

### Límites
- Las herramientas JavaScript no son un sandbox real (se documenta; las importadas empiezan desactivadas).
- El tool calling en el teléfono depende de la plantilla del modelo; con modelos pequeños usa el modo JSON.

## v0.2.0 — Fase 2 (memoria, lorebook, cards)

### Nuevo
- **Mis partidas** (pendiente de la Fase 1): varias partidas guardadas; crear, cargar, renombrar y borrar (con confirmación). Guardado automático en archivos JSON (`saves/`). La partida de la v0.1 se migra sola.
- **Memoria de 3 capas** por partida: Macro (5000 tokens, por categorías), Reciente (3000) e Inmediato (2000). Pantalla para verlas y editarlas; presupuestos editables en Ajustes.
- **Consolidación** automática cada N turnos (N = 20 por defecto) y manual. El modelo puede crear categorías nuevas, que se registran en Macro, y vuelca entradas al lorebook. El texto que sale de Reciente también va al lorebook.
- **Lorebook inteligente y editable**: palabras clave + relevancia, activa / siempre incluida, activación por palabras clave en los últimos eventos y en la acción, inyección dentro de un presupuesto.
- **Character Cards V1/V2/V3** en JSON o PNG (`chara` / `ccv3`): como protagonista o como PNJ en la escena actual; su `character_book` va al lorebook.
- **Panel de la máquina de estados de Waidrin** (Estado / depuración): estado actual, paso en curso, transiciones y texto inyectado en el último prompt.
- **LoRAs de texto** (GGUF) en el motor del teléfono, con escala, vía `applyLoraAdapters` de llama.rn.
- **MoE base**: opciones `n_cpu_moe` y `use_mmap`; detección de MoE (número de expertos) al cargar el modelo; guía de modelos MoE para 16 GB en el README.
- **Resumen automático de escenas** conectado a la memoria Reciente y al lorebook.
- Ganchos del motor (`packages/engine/src/hooks.ts`) para extender Waidrin sin reescribirlo.
- Pruebas unitarias (`npm run test:unit`), también en CI.

### Cambiado
- «Nueva partida» ya no borra la partida actual: crea una nueva y la anterior queda en Mis partidas.

## v0.1.0 — Fase 0
- Primera versión: motor de Waidrin en React Native/Expo, API compatible con OpenAI, servidor LAN y llama.cpp en el teléfono (llama.rn), ES/EN, APK por GitHub Actions.
