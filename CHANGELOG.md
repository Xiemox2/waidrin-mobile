# Changelog

Roadmap creado por Xiemox2 (y detallado con Grok). Toda la aplicación fue compilada y desarrollada por Hern, un Grok Bot, para Xiemox2.

## v0.7.0 — motor actualizable, interfaz estilo Layla, paleta editable

### Nuevo
- **Motor llama.cpp actualizable desde la app** ([docs/ENGINE-UPDATES.md](docs/ENGINE-UPDATES.md)):
  - **CI:** el workflow `engine.yml` compila llama.rn 0.12.9 con un tag de llama.cpp y saca los envoltorios JNI/JSI del propio APK para que coincidan el NDK y React Native. Publica la prerelease `engine-<tag>` con sha256 por archivo, `manifest.json` firmado con Ed25519 y el modelo de prueba `stories260K.gguf`.
  - **Parche nativo** (patch-package, `WaidrinEngine.java` y un gancho en `RNLlama.loadNative`):
    - carga el motor elegido desde `files/engines/<build>/`;
    - pone la bandera `loading.txt` antes de cargar una versión sin verificar;
    - si el arranque anterior murió, vuelve atrás sola (a la última buena o a la incluida) y deja el motivo en `rollback.txt`.
  - **Ajustes → Modelo / motor → Versiones del motor:**
    - buscar versiones, descargar solo la variante de la CPU y verificar firma y sha256;
    - activar una versión, volver al motor incluido o borrar las versiones viejas (siempre se guardan la incluida y la última buena);
    - aviso de **reinicio obligatorio**, con el módulo local `waidrin-restart`.
  - **Prueba de humo** al arrancar: 8 tokens con el modelo diminuto, antes de cualquier otro uso de llama.rn. Hay un banner que avisa del resultado o de la vuelta atrás.
- **Interfaz estilo Layla:**
  - pestañas inferiores Chats / Personajes / Historia / Más / Ajustes en lugar del menú ☰;
  - centro «Más» con iconos y grupos;
  - Ajustes por categorías con icono (Modelo / motor, Memoria, Imágenes, Voz, Avatar, Herramientas, Apariencia, Datos / copias, Avanzado / depuración, Acerca de), y pestañas superiores en Modelo / motor;
  - personajes en cuadrícula con avatar;
  - burbujas de chat con avatar (o iniciales).
- **Paleta editable:**
  - nuevo tema predeterminado **morado + negro OLED**;
  - predefinidos dorado/oscuro, claro y medianoche;
  - paleta personalizada (7 colores) con selector y hex, vista previa en vivo e importación / exportación en JSON;
  - los botones usan un color de texto legible sobre el acento.

### Cambiado
- Los usuarios que nunca eligieron un tema pasan al nuevo predeterminado. Quien eligió un tema o un acento lo conserva (`appearance.themeChosen`).
- La historia queda montada bajo las demás pestañas, así que un turno en curso no se interrumpe al cambiar de pestaña.

### Pruebas
- `tests/v070.test.ts` (14 pruebas):
  - paleta, migración e importación / exportación;
  - firma del manifiesto (con una firma real de la clave de CI), sha256 por bloques, catálogo, variante;
  - lógica de bandera y vuelta atrás (humo correcto o fallido, reintento, poda, reinicio pendiente);
  - mapa de navegación (todo accesible y con textos en es/en).
- `tests/v06.test.ts` ahora espera 14 colores por paleta.

### Sin probar todavía
- Todo lo nativo en el teléfono: la carga desde `files/`, el reinicio, la vuelta atrás tras un cierre real y la variante Hexagon descargada.

## v0.6.1 — Fase 5 (ampliación): herramientas forzadas, avatar 3D VRM, memoria de chats

### Nuevo
- **Herramientas en Chat / Agente**:
  - **Selector de herramientas** en los ajustes del chat y en el modo juego: Auto / Obligatorio / Esta herramienta…, que fuerza la llamada en el primer paso.
    - En las API compatibles con OpenAI se envía `tool_choice` (`"required"` o `{type: "function", …}`).
    - En el teléfono se usa `tool_choice: "required"` con solo la herramienta elegida.
    - En el modo JSON se usa un esquema cuya única acción posible es `call_tool`.
  - **Comandos directos** de herramientas: `/calc`, `/wiki`, `/date`, `/fetch`, el nombre de la herramienta o un prefijo único. El texto va al primer parámetro de texto, `lang` toma el idioma de la interfaz y también se puede escribir un objeto JSON.
    - En Chat se guardan la llamada, el resultado y una respuesta visible.
    - En el juego, el resultado entra en la próxima narración (solo si las herramientas están activadas en esa partida).
  - Botones «Abrir ☰ → Herramientas» e «Instalar las herramientas de ejemplo» en el aviso «el agente no tiene herramientas».
- **Avatar 3D (VRM)**:
  - **Visor**: three.js r180 + @pixiv/three-vrm 3.4 empaquetados en una página (`vrm-viewer/`, `npm run build:vrm`) dentro de `react-native-webview`, sin red.
  - **Importar `.vrm`**: por card (editor de cards) o por personaje de la partida (☰ → Novela visual, botón «3D»; se guarda como imagen de tipo `vrm`, así que va en el ZIP y en la sincronización).
  - **Expresiones**: las expresiones de la app (28 emociones y nombres en español) se convierten en pesos de happy / angry / sad / relaxed / surprised.
  - **Gestos**: nod, shake, jump, tremble, bow, lean y el nuevo **wave**, animados con huesos.
  - **En reposo**: respira, parpadea y dirige la mirada.
  - **Boca**: se mueve mientras llega el texto, con visemas aproximados (aa / ih / ou / ee / oh a partir del texto y de la velocidad de la voz) mientras se lee en voz alta.
  - **Modo compañero** a pantalla completa en Chat / Agente (botón ✦): avatar, subtítulos, dictado, envío y cambio entre busto y cuerpo entero.
  - Interruptor «Usar avatares 3D» (☰ → Novela visual). Si el modelo falla, se vuelve al 2D.
- **Memoria persistente de chats** (☰ → Memoria de chats):
  - Datos del usuario y, por personaje (por nombre), lo que pasó y la relación. Se comparten entre todos los chats.
  - **Extracción**: cada N mensajes (6 por defecto) y al salir del chat, con un JSON corto (≤ 4 datos de ≤ 160 caracteres) restringido por esquema, apto para 1B.
  - **Deduplicación** por similitud. Como máximo 80 datos por lista.
  - **Inyección**: datos fijados, luego por palabras clave del contexto y luego por recencia, dentro del presupuesto (350 tokens por defecto).
  - **Pantalla**: ver, editar, fijar, borrar, añadir, olvidar un personaje u olvidarlo todo, y pausar. En cada chat: «No recordar este chat» y «Recordar ahora».
  - **ZIP / sincronización**: va en el ZIP (`chat-memory.json`: la memoria del usuario y la de los personajes cuyas cards están en la partida) y en la sincronización LAN; al importar se fusiona sin duplicados.
- **Motor en el teléfono** (Ajustes): muestra el build activo de llama.cpp y busca versiones nuevas de la app en GitHub Releases. El cambio de motor dentro de la app, con vuelta atrás automática, queda analizado y diseñado en `docs/ENGINE-UPDATES.md` como primer punto de la Fase 6 (no implementado).
- **Corrección:** el Markdown ya no convierte en cursiva las operaciones con asteriscos («12 * 8^2 = 12 * 64», «2*3*4»). Solo hay énfasis cuando `*` / `**` rodean el texto sin espacios por dentro, como en CommonMark.
- Pruebas nuevas: `tests/v061.test.ts`.

### Límites
- **Nada se probó en un teléfono.**
- **Visor VRM:** se comprobó en Chrome de escritorio (headless, SwiftShader) con un modelo de ejemplo VRM 1.0: carga, brazos en reposo, expresiones, visemas, saludo y encuadre. No se probó en el WebView de Android. Los modelos grandes (> 50 MB) pueden tardar o fallar en cargar.
- **Labios:** la sincronía es aproximada (texto y velocidad), no a partir del audio.
- **Live2D:** pendiente.
- **Memoria de chats:** usa palabras clave y recencia, no embeddings; cada extracción es una petición extra.
- **Plantillas / tokens de parada:** la corrección del chat template y de los tokens de parada (OLMoE) está en pausa por decisión del usuario y no se incluye.

## v0.6.0 — Fase 5 (modo director, agentes avanzados, editor de lorebook, temas, plugins, multijugador LAN, imágenes en red, copias automáticas, compresión de memoria)

### Nuevo
- **Modo Director** (activado por defecto; ☰ → Memoria): un plan oculto de unos 1k tokens con arcos, tensiones, objetivos, próximos momentos y secretos.
  - Es independiente del «pensar» visible del modelo y nunca aparece en la historia; solo se ve en ☰ → Depuración.
  - Se actualiza al empezar, cada N turnos (6 por defecto) y en momentos clave: lugar nuevo, personaje nuevo o un gran suceso detectado por palabras clave es/en.
  - Entra solo en el prompt de narración, dentro de su presupuesto (contado en el presupuesto de contexto). Si algo se filtrara a una narración, se quita.
  - Se guarda con la partida, va en el ZIP (`director.json`) y viaja en la sincronización LAN.
- **Compresión inteligente de la memoria**: primero se quitan frases repetidas entre capas (sin modelo). Si una capa sigue por encima del 85 % de su presupuesto, el modelo la reescribe conservando los datos clave, que van a una categoría «Datos clave». Un resultado que pierde nombres, no es más corto o está vacío se descarta. Automático (desactivable) y con un botón «Comprimir ahora».
- **Agente avanzado** en Chat / Agente (se elige al crear el chat):
  - `make_plan`: plan por pasos.
  - `task_memory`: lista de tareas persistente en el chat, visible en sus ajustes.
  - `delegate`: un agente ayudante con las mismas herramientas, sin delegación propia y con 3 pasos como máximo.
- **Editor de lorebook completo**: búsqueda, filtros (activas, desactivadas, constantes, activas ahora, avanzadas, por origen), selección múltiple (activar, desactivar, constante, borrar), duplicar, fusionar y vista previa de lo que activaría un texto con las reglas reales. Importar / exportar World Info como antes.
- **Temas y personalización** (Ajustes → Apariencia): oscuro, claro o medianoche; color de acento (6 predefinidos o #hex); tamaño y fuente del texto de la historia; diseño de la novela visual (clásico, lateral, compacto).
- **Plugins declarativos** (☰ → Plugins, formato en `docs/PLUGINS.md`): texto para los prompts, /comandos y paneles. Sin código ni red; los importados empiezan desactivados y activarlos pide confirmar una advertencia. Incluye un plugin de ejemplo.
- **Multijugador LAN (básico)** (☰ → Multijugador LAN): un anfitrión y jugadores por turnos en la misma partida, compartiendo el protagonista. Usa el servidor y el código de la sincronización LAN; el anfitrión narra las acciones de los jugadores y puede saltar turnos. Roles, permisos y tiempo real quedan para la Fase 6.
- **Local Dream / Nightmare en otro dispositivo de la red**: botón «Buscar en la red local» (puertos 8081 / 8820 de tu subred). Con un servidor remoto no se hace la orquestación de RAM ni se abre la app; esta sigue igual cuando el servidor es el mismo teléfono.
- **Copia de seguridad automática** (☰ → Partidas): ZIP cada N horas en una carpeta elegida, de la partida abierta o de todas, conservando las K más recientes de cada partida. Solo se borran archivos `waidrin-backup-…`.
- Pruebas nuevas: `tests/v06.test.ts`.

### Límites
- **Nada se probó en un teléfono** (comprobación de tipos, pruebas unitarias y compilación en CI).
- **Modo Director y compresión:** dependen de que el modelo devuelva JSON válido; con modelos pequeños el plan puede ser pobre. Cada actualización del director y cada compresión es una petición extra al modelo.
- **Multijugador:** es solo por turnos, con sondeo cada 2,5 s y sin roles. El anfitrión debe tener la app abierta. Usa el servidor TCP experimental de la sincronización LAN.
- **Imágenes en red:** la búsqueda solo mira tu /24 y los puertos por defecto, y el servidor de la otra app tiene que aceptar conexiones de red. Local Dream normalmente escucha solo en 127.0.0.1 y necesita su opción de red.
- **Temas:** el tamaño de texto afecta a la historia, a los chats y a la novela visual, no a toda la interfaz. Al cambiar el tema la pantalla se recarga. El cuadro de diálogo de la novela visual sigue oscuro.
- **Copias automáticas:** solo se hacen con la app abierta (al arrancar y tras cada turno); no hay tarea en segundo plano.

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
