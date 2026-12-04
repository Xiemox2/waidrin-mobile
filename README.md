# Waidrin Mobile

**Juego de rol con IA para Android, basado en el motor [Waidrin](https://github.com/p-e-w/waidrin).**
Hecho con React Native + Expo. En español y en inglés desde el inicio.

> Roadmap creado por Xiemox2 (y detallado con Grok). Toda la aplicación fue compilada y desarrollada por Hern, un Grok Bot, para Xiemox2.

Estado: **v0.7.0** (motor llama.cpp actualizable desde la app con vuelta atrás automática, interfaz por pestañas estilo Layla y paleta de colores editable, con morado + negro OLED por defecto; Fase 5: modo director, agentes avanzados, editor de lorebook, temas, plugins, multijugador LAN básico, imágenes en red, copias automáticas y compresión de memoria; v0.6.1: herramientas forzadas y /comandos, avatar 3D VRM con modo compañero y memoria persistente de chats), versión de prueba temprana. Novedades en [CHANGELOG.md](CHANGELOG.md).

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

**llama.cpp actualizable:** la versión de llama.cpp es la que trae el paquete `llama.rn`. Para actualizarla se cambia la versión en `package.json` y GitHub Actions compila un APK nuevo. Desde la v0.7.0 también se pueden descargar motores más nuevos dentro de la app (ver abajo). La versión exacta se ve en *Ajustes → Motor de IA → En el teléfono*.

## v0.7.0: motor actualizable, interfaz estilo Layla y paleta editable

- **Interfaz por pestañas** (abajo): **Chats** (Chat / Agente), **Personajes**, **Historia** (el juego), **Más** y **Ajustes**. Sustituyen al menú ☰. Todo lo que estaba en el ☰ sigue accesible:
  - **Más** agrupa con iconos: Juego (partidas, ramas, estilo, memoria, lorebook, novela visual, multijugador, nueva partida), Agente y memoria (herramientas, plugins, memoria de chats, memoria vectorial) y Dispositivos (sincronización LAN).
  - **Ajustes** tiene categorías con icono: Modelo / motor, Memoria, Imágenes, Voz, Avatar, Herramientas, Apariencia, Datos / copias, Avanzado / depuración y Acerca de. Las pantallas densas (Modelo / motor) se dividen en pestañas.
  - En las secciones de abajo, «☰ → X» ahora es **Más → X** o **Ajustes → X**.
- **Personajes en cuadrícula** de tarjetas con avatar (o iniciales). Al tocar una se abre su ficha con las acciones de siempre.
- **Burbujas de chat** limpias: las tuyas a la derecha y las de la IA a la izquierda con su avatar. Los colores salen de la paleta.
- **Paleta editable** (Ajustes → Apariencia):
  - **Predeterminada: morado + negro OLED** (fondo `#000000`, acentos `#8B5CF6` / `#A78BFA`, tarjetas gris muy oscuro).
  - **Otros predefinidos:** el dorado/oscuro anterior, claro y medianoche.
  - **Personalizado:** primario, secundario, fondo, superficie, texto, burbujas tuyas y de la IA. Se eligen con un selector de colores (tonos y grises) o en hex, con **vista previa en vivo**.
  - **Exportar / importar** la paleta en JSON (compartir, archivo o pegar).
  - Si nunca elegiste un tema, pasas al nuevo predeterminado; si elegiste uno, se respeta.
- **Motor llama.cpp actualizable** (Ajustes → Modelo / motor → Motor llama.cpp; detalles en [docs/ENGINE-UPDATES.md](docs/ENGINE-UPDATES.md)):
  - Un job de CI compila llama.rn 0.12.9 con otro tag de llama.cpp y lo publica como release `engine-*`, con sha256 y firma Ed25519.
  - La app descarga solo la variante de tu CPU, la verifica y la activa. **Hace falta reiniciar la app** (botón «Reiniciar ahora»).
  - Al arrancar, un modelo diminuto la prueba. Si falla o la app se cierra de golpe, **vuelve sola** al motor anterior y lo avisa.
  - Siempre se conservan el motor incluido en el APK y el último bueno.

### Límites honestos de la v0.7.0
- **Nada de esto se ha probado aún en el teléfono:**
  - la carga de un motor descargado (`System.load` desde `files/`), el reinicio automático y la vuelta atrás tras un cierre real;
  - la variante Hexagon descargada. La prueba de humo usa CPU, así que no detecta fallos que solo ocurran en el NPU.
- Solo se aceptan motores compilados para la misma llama.rn (0.12.9) y React Native (0.83). Un llama.rn nuevo sigue requiriendo un APK nuevo.
- El aviso de vuelta atrás es un banner dentro de la app, no una notificación del sistema.
- La interfaz nueva solo se comprobó con TypeScript, las pruebas y el empaquetado (Hermes), no en el teléfono ni con capturas.

## v0.6.1: herramientas forzadas, avatar 3D (VRM) y memoria de chats

- **Herramientas: Auto / Obligatorio / Esta herramienta…** (ajustes del chat y ☰ → Memoria vectorial / herramientas para el modo juego). Con un modo forzado, el modelo debe llamar a una herramienta en su primer paso: `tool_choice` en las API, y un esquema que solo permite la llamada en el modo JSON y en el teléfono.
- **Comandos directos**: `/calc 2+2`, `/wiki Mérida`, `/date`… ejecutan la herramienta sin el modelo. En Chat el resultado queda en la conversación; en el juego va a la próxima narración.
- El aviso «agente sin herramientas» lleva botones para abrir ☰ → Herramientas e instalar los ejemplos.
- **Avatar 3D (VRM) estilo compañero**:
  - Se importa un `.vrm` por card (editor de cards) o por personaje de la partida (☰ → Novela visual; va en el ZIP).
  - Se dibuja con three.js + three-vrm en un WebView, sin internet.
  - Las etiquetas `[expr:]` mueven las expresiones VRM (happy / angry / sad / relaxed / surprised) y las `[anim:]` los gestos (nod, shake, jump, tremble, bow, lean, wave).
  - Respira, parpadea y mira alrededor. Mueve la boca mientras llega el texto y hace visemas aproximados (a partir del texto) mientras la voz lee.
  - **Modo compañero** a pantalla completa en Chat / Agente (botón ✦), con busto o cuerpo entero.
- **Memoria persistente de chats** (☰ → Memoria de chats):
  - Guarda datos sobre ti y, por personaje, lo que pasó entre ustedes.
  - El modelo los extrae cada N mensajes y al salir del chat, con JSON corto y gramática (apto para 1B). Se deduplican y entran en el prompt dentro de un presupuesto.
  - Se pueden ver, editar, fijar (★), borrar y pausar, y hay un interruptor «No recordar este chat».
  - Viaja en el ZIP y en la sincronización LAN.

### Límites honestos de la v0.6.1
- Nada se probó en un teléfono.
- El visor 3D se probó en Chrome de escritorio con un modelo VRM 1.0 de ejemplo (carga, expresiones, boca, saludo, busto / cuerpo entero), pero no en el WebView de Android. Si un modelo no carga, se muestra el avatar 2D.
- La sincronía de labios es aproximada (a partir del texto y de la velocidad de la voz, no del audio).
- Live2D sigue pendiente.
- La memoria de chats elige los datos por palabras clave y por recencia (aún no usa embeddings). Cada extracción es una petición extra al modelo.
- La corrección de plantillas / tokens de parada queda en pausa, como pidió el usuario.
- **Motor actualizable:** hoy llama.cpp se actualiza con cada APK. Ajustes muestra el build activo y busca versiones nuevas. El cambio de motor dentro de la app, con vuelta atrás, está diseñado en [docs/ENGINE-UPDATES.md](docs/ENGINE-UPDATES.md) para la Fase 6.

## v0.6.0: Fase 5

- **Modo Director** (☰ → Memoria; plan visible solo en ☰ → Depuración):
  - Plan privado de ~1k tokens (arcos, tensiones, objetivos, próximos momentos, secretos), activado por defecto.
  - Se actualiza cada N turnos y en momentos clave (lugar o personaje nuevo, gran suceso).
  - Solo entra en el prompt de narración, dentro de su presupuesto, y nunca se muestra en la historia.
  - Va con la partida, en el ZIP (`director.json`) y en la sincronización LAN.
- **Compresión inteligente de la memoria**: elimina duplicados y, cerca del límite, el modelo resume conservando los datos clave. Un resultado inseguro se descarta.
- **Agente avanzado** (Chat / Agente): plan por pasos, memoria de tareas persistente por chat y delegación a un agente ayudante.
- **Editor de lorebook**: búsqueda, filtros, edición en lote, duplicar, fusionar, vista previa de activación e importar / exportar.
- **Apariencia** (Ajustes): temas oscuro / claro / medianoche, acento, tamaño y fuente del texto, diseños de la novela visual.
- **Plugins declarativos** (☰ → Plugins; [docs/PLUGINS.md](docs/PLUGINS.md)): hooks de prompt, /comandos y paneles. Sin código; se importan desactivados y se activan con advertencia.
- **Multijugador LAN básico** (☰ → Multijugador LAN): anfitrión y jugadores por turnos sobre la sincronización LAN.
- **Imágenes en otro dispositivo**: búsqueda en la red de Local Dream / Nightmare. La orquestación de RAM solo se hace si el servidor es local.
- **Copias de seguridad automáticas** (☰ → Partidas): ZIP periódico en una carpeta, con rotación.

### Límites honestos de la v0.6.0
- Nada se probó en un teléfono (comprobación de tipos, `tests/v06.test.ts` y la compilación en CI).
- El director y la compresión hacen peticiones extra al modelo.
- El multijugador es básico: turnos, sondeo, sin roles, y el anfitrión debe tener la app abierta.
- Las copias automáticas solo se hacen con la app abierta.
- Detalles en el [CHANGELOG](CHANGELOG.md).

## v0.5.1: avatar controlado por el modelo y herramientas con advertencia

### Avatar en tiempo real (☰ → Novela visual → Avatar controlado por el modelo)
- El modelo escribe etiquetas ocultas en su texto; la app las lee **mientras llega el texto** (también si una etiqueta llega partida entre dos trozos) y las quita de lo que ves. Formato:
  - `[expr:happy]` cambia la expresión del personaje que habla; `[expr:Borin=angry]` la de un personaje con nombre.
  - `[anim:nod]` lanza un gesto en el que habla; `[anim:Borin=jump]` en uno con nombre. Gestos: `nod` (asentir), `shake` (negar), `jump`, `tremble`, `bow`, `lean`.
  - La clave no distingue mayúsculas, vale `:` o `=`, y un nombre desconocido se ignora (la etiqueta igualmente se oculta).
- Al modelo se le dice qué expresiones ofrece el pack de sprites de cada personaje. Sin etiquetas, se usa el clasificador por palabras clave. Se puede desactivar (entonces no se añade nada al prompt), y las animaciones se pueden apagar aparte.
- Animación 2D sobre el sprite (Animated nativo): fundido entre expresiones, respiración, «hablar» mientras llega el texto, parpadeo (solo con un sprite `blink`/`eyes_closed`) y los gestos. Funciona en la novela visual y en Chat / Agente (avatar arriba, y la expresión del mensaje en su avatar pequeño).
- `src/avatar/renderer.ts` define la interfaz `AvatarRenderer` para añadir en el futuro Live2D / 3D; **no está implementado**.

### Herramientas con advertencia
- Se eligen **al crear** la partida (primera pantalla del asistente) o el chat Chat / Agente, con un valor por defecto en Ajustes. Activarlas pide confirmar una advertencia (código y red de las herramientas importadas, solo las de confianza, peticiones extra al modelo en cada turno). Desactivarlas es inmediato.
- Una partida ya creada se puede cambiar en ☰ → Memoria vectorial / herramientas, siempre con la misma advertencia. Partidas antiguas, importadas o sincronizadas: desactivadas.

### Límites honestos de la v0.5.1
- Nada se probó en un teléfono (comprobación de tipos, `tests/v051.test.ts` y la compilación en CI). El parpadeo es un fotograma de ojos cerrados, no una animación de párpados.

## v0.5.0: Fase 4

### Memoria vectorial / RAG (☰ → Memoria vectorial / herramientas)
- La historia (en fragmentos por escena), el lorebook y la memoria Macro se convierten en vectores; antes de cada turno se buscan los momentos anteriores más parecidos a lo que pasa y se añaden al prompt dentro de un presupuesto de tokens (por defecto 5 fragmentos, similitud ≥ 0.3, 600 tokens, omitiendo los últimos 8 eventos que ya están en el contexto). Convive con las 3 capas de memoria y el lorebook.
- **Embeddings en el teléfono** con llama.rn (un contexto aparte con `embedding: true`, que se descarga tras cada uso si quieres ahorrar RAM y que también se libera antes de abrir Local Dream / Nightmare), o un servidor **`/v1/embeddings`** (llama.cpp `--embeddings`, LM Studio, OpenAI…). Modelos sugeridos para descargar: multilingual-e5-small Q8_0 (132 MB, recomendado en español), nomic-embed-text v1.5 Q4_K_M (84 MB, inglés), bge-m3 Q4_K_M (438 MB). También se puede importar un `.gguf`. Prefijos `query:`/`passage:` (e5) y `search_query:`/`search_document:` (nomic) automáticos.
- Índice incremental por partida en `vectors/<id>.json` (solo se vuelven a calcular los fragmentos nuevos o cambiados; todo si cambias de modelo), exportado como `vectors.json` en el ZIP.

### World Info avanzado (☰ → Lorebook → Avanzado)
- Palabras clave con **regex** (`/patrón/flags`), **claves secundarias** con lógica Y alguna / Y todas / NO alguna / NO todas, **recursión** con límite de profundidad (0-5, por defecto 2) y las opciones «no la activan otras» / «no activa otras», **probabilidad** (tirada fija por turno), **sticky / cooldown** en turnos, **posición** (antes / después / al final del prompt, esta última con el gancho nuevo `getPromptSuffix`), **grupos de inclusión** con peso.
- Importar / exportar **World Info de SillyTavern** (JSON `entries`, arrays o `character_book`); las cards V2/V3 conservan esos campos.

### Herramientas en modo juego (☰ → Memoria vectorial / herramientas)
- Interruptor: antes de cada narración, un paso corto del agente puede consultar las herramientas integradas **search_story_memory** (RAG, o búsqueda por palabras si el RAG está apagado) y **lookup_lorebook**, y opcionalmente tus herramientas instaladas (las que usan internet solo si quitaste la confirmación). Sus notas van al prompt. Las integradas también se ofrecen en el modo Chat / Agente con el agente activado.

### Novela visual y avatares (☰ → Novela visual)
- Modo novela visual en la historia: fondo del lugar (importado o la imagen de escena generada), **sprite** del personaje que habla con una **expresión** según la emoción de la página (clasificador por palabras clave en español e inglés, con los 28 nombres de SillyTavern y equivalencias si falta alguno), cuadro de diálogo (toca para avanzar, mantén pulsado para retroceder, ⟲ narración anterior).
- Importar **packs de sprites** en ZIP o carpeta (`Nombre/joy.png…` o un pack plano de un personaje); fondos por lugar y avatares por personaje (se guardan con la partida y van en el ZIP).
- **Avatares** de cards: una card PNG se queda como avatar al importarla, o eliges una imagen. Se ven en Personajes, en el modo Chat / Agente (opcional) y en la novela visual.

### Editor de Character Cards (☰ → Personajes → Editar / + Crear)
- Nombre, apodo, descripción, personalidad, escenario, saludo y saludos alternativos, diálogos de ejemplo, prompt de sistema, instrucciones tras el historial, notas, creador, versión, etiquetas, lorebook de la card y avatar.
- Exportar a **JSON V2**, **JSON V3** o **PNG** (con los chunks `chara` y `ccv3`, como SillyTavern) en la carpeta de exportación.

### Sincronización LAN (☰ → Sincronización LAN) — experimental
- Un teléfono hace de **servidor** (muestra dirección y un **código de 6 dígitos**); el otro se empareja con el código y obtiene un token de sesión. Solo direcciones de red local; 5 códigos erróneos bloquean el emparejamiento 5 minutos.
- **Comparar** muestra cada partida: enviar la mía, recibir la suya, al día o **conflicto** (cambiada en los dos desde la última sincronización): la mía / la suya / ambas (cada lado conserva la suya y recibe la otra como copia) / omitir. Las partidas viajan como el mismo ZIP de Exportar (imágenes y vectores incluidos).
- «Traer tarjetas y lorebook» fusiona las cards y el lorebook de la partida actual del otro teléfono en la tuya.

### Límites honestos de la v0.5.0
- **Nada de esto se probó en un teléfono**: solo comprobación de tipos, pruebas unitarias (`tests/v05.test.ts`) y la compilación del APK en CI. Lo más delicado: los embeddings con llama.rn en el teléfono y el servidor TCP de la sincronización.
- La sincronización usa `react-native-tcp-socket`, un módulo nativo antiguo que funciona por la capa de compatibilidad de la nueva arquitectura de React Native: puede fallar al recargar la app o con la pantalla apagada. Hay que mantener la pantalla abierta en el servidor. Sin HTTPS (solo red local + código + token). Los chats del modo Chat y los ajustes no se sincronizan.
- La emoción de los sprites la decide un clasificador sencillo por palabras clave, no el LLM (pendiente). La novela visual muestra solo las narraciones (las presentaciones de personajes y lugares siguen en el modo normal).
- El RAG añade una búsqueda (rápida) por turno y una indexación en segundo plano tras cada turno; en el teléfono comparte la NPU/CPU con el modelo de texto, por turnos.
- Las herramientas en modo juego suman 1-2 peticiones al modelo por turno; con modelos pequeños en el teléfono pueden no usar bien las herramientas.

## v0.4.1: Nightmare Mobile y orquestación con las apps de imágenes

### Nightmare Mobile como motor de imágenes (☰ → Imágenes → Nightmare)
- [Nightmare Mobile](https://github.com/AbrahamPaulJ/nightmare-mobile) (paquete `com.abrah.nightmare`) parte del servidor NPU de Local Dream, pero **su API no es la misma**: tiene una **API local propia** en el puerto **8820**, apagada por defecto, con **token**, y una capa compatible con **Automatic1111** (`POST /sdapi/v1/txt2img`, `GET /sdapi/v1/sd-models`, `GET /sdapi/v1/progress`; `GET /info` sin token). Fuente: su `guide/pages/reference/api.md` y `app/.../api/A1111.kt`.
- Actívala una vez en Nightmare: **Settings → Advanced → API → Listen on the local network**. Copia el token en Waidrin (se guarda cifrado). URL en el mismo teléfono: `http://127.0.0.1:8820`. Si la dejas encendida, Nightmare la vuelve a arrancar cada vez que se abre.
- Checkpoint: sí (`override_settings.sd_model_checkpoint`; botón «Ver los modelos de la app»). Progreso: sí. LoRAs por `<lora:…>` y hires fix: **no** (esa API no los lee; punto rojo).

### Orquestación automática (☰ → Imágenes → App de imágenes en este teléfono)
Cuando hay que generar una imagen con Local Dream o Nightmare **en el mismo teléfono** y el modelo de texto corre **en el teléfono** (llama.rn):
1. **Libera el modelo de texto de la RAM**: espera a que termine lo que esté generando, bloquea nuevas generaciones y hace `context.release()`.
2. Si el servidor de imágenes no responde, **abre la app** (intent de arranque de Android con el nombre de paquete real) y **espera** sondeando su servidor (`/health` en Local Dream, `/info` en Nightmare) hasta el tiempo límite.
3. **Genera** (todas las imágenes en cola, en una sola sesión).
4. **Intenta volver** a Waidrin (Android puede impedirlo si la app está en segundo plano; entonces vuelve tú, la imagen ya queda guardada).
5. **Vuelve a cargar el modelo de texto**: en el siguiente turno (por defecto) o justo después de la imagen.

Opciones: «Liberar modelo de texto al generar» (encendida), «Volver a cargar el modelo de texto» (siguiente turno / justo después), «Abrir la app automáticamente», «Volver a Waidrin después de la imagen» y el tiempo de espera (90 s). Punto rojo si el modelo de texto no está en el teléfono o el servidor de imágenes está en un PC.

**Local Dream y el modelo:** Local Dream no tiene un intent para arrancar su backend ni cargar un modelo. El backend (puerto 8081) arranca cuando eliges un modelo dentro de la app. **Opcional:** si activas su **modo host** (⋮ → Device link → Enter host mode), Waidrin puede **elegir y cargar el modelo solo** con su API de control (puerto 8808: `GET /models`, `POST /select`, `GET /status`; fuente `remote/RemoteProtocol.kt`, desde la 3.0.0-alpha.7). Ojo: el modo host abre los dos puertos a tu wifi sin contraseña.

**Errores:** si la app no está instalada, Waidrin ofrece abrir su página oficial de descarga (GitHub Releases). También hay mensajes claros cuando el servidor no responde a tiempo (con lo que hay que activar en cada app), cuando falla la carga del modelo y cuando no se puede volver a cargar el modelo de texto (se reintenta en el siguiente turno).

**Android 11+:** el APK declara `<queries>` para `io.github.xororz.localdream` y `com.abrah.nightmare` (plugin `plugins/withPackageQueries.js`). Sin eso no se podría ver si están instaladas ni abrirlas.

### Límites honestos de la v0.4.1
- **Ninguna de las dos apps tiene un intent o enlace profundo** para arrancar su servidor o cargar un modelo; solo se abren con el lanzador. La primera vez hay que activar la API de Nightmare, o cargar un modelo o el modo host en Local Dream, a mano.
- Volver a Waidrin automáticamente depende de Android (restricciones de abrir actividades desde segundo plano). Puede no funcionar en Android 14–16.
- Mientras se genera una imagen con el modelo de texto liberado, el siguiente turno **espera** a que termine la cola de imágenes.
- No se probó con Local Dream ni Nightmare reales ni en el teléfono: la orquestación está cubierta con pruebas unitarias con simulaciones (`tests/v041.test.ts`), y los puertos, rutas y paquetes salen del código fuente público de cada app (Local Dream 3.0.0-alpha.8 y Nightmare 1.6.364, diciembre de 2026).

## v0.4.0: Fase 3

### Arreglado: protagonista sin preguntas de género/raza
- Al crear el protagonista con la IA ya no hay botones de género ni raza. La app pone **«humano»** y le dice al modelo *«human (you choose the gender)»*: el modelo elige el género y lo escribe en la ficha. Si quieres otra cosa, usa tu propia card.

### Imágenes (☰ → Imágenes)
- **Motor de imágenes intercambiable**:
  - **Local Dream** (SD 1.5 / SDXL en la NPU Snapdragon): Local Dream trae un *servidor backend* (`POST /generate`, respuesta SSE). Abre Local Dream en el mismo teléfono, carga un modelo, déjalo abierto y usa `http://127.0.0.1:8081`. Los modelos y LoRAs se importan dentro de Local Dream.
  - **WebUI** (AUTOMATIC1111 / Forge / SD.Next, `/sdapi/v1/txt2img`) en tu PC o red local: modelo (checkpoint), **LoRAs** (`<lora:nombre:peso>`) y **escalador** (*hires fix*: factor y upscaler).
  - **API compatible con OpenAI** (`/images/generations`, `b64_json`).
  - **En el dispositivo**: opción reservada, **no disponible**. Ver límites.
- Prompt de estilo, prompt negativo, tamaño, pasos, CFG y semilla. Botón «Probar».
- **Automático (interruptor)**: genera una imagen al entrar en un **lugar nuevo** y/o al conocer un **personaje nuevo**, en una cola de una en una. También se puede pedir a mano (🖼 en las tarjetas de lugar/personaje del chat).
- Las imágenes se guardan **con la partida** (`images/<partida>/`) y se borran con ella.

### Chats de grupo (☰ → Chat / Agente)
- Al crear un chat puedes elegir **varias cards**. Modos de turno: **por turnos** (rota), **todos responden**, **por mención** (responde quien nombres) y **manual** (tú eliges con los botones «Que responda:»). Se cambia también en ⚙.
- Cada personaje ve sus propias frases como suyas y las de los demás con su nombre, así no se confunden. Funciona con el agente y las herramientas.

### Voz (☰ → Voz)
- **Leer en voz alta** (🔊 en cada narración y mensaje, y lectura automática opcional): con el **TTS del sistema Android** (elige voz, velocidad y tono) o un **servidor HTTP compatible con OpenAI** (`/v1/audio/speech`), por ejemplo **Kokoro-FastAPI** (voz por defecto `ef_dora`).
- **Dictado** (🎤 en la caja de texto): con el **reconocimiento de voz del sistema** (`expo-speech-recognition`) o grabando y mandando el audio a un servidor **Whisper** (`/v1/audio/transcriptions`).

### Estilo por partida (☰ → Estilo de narración)
- Tono, largo de la narración, persona (1.ª/2.ª/3.ª), tiempo verbal, cantidad de diálogo e instrucciones libres. Se inyecta al final del prompt de narración por un gancho del motor (`getNarrationStyle`).

### Ramas / viaje en el tiempo (☰ → Ramas)
- Tras cada turno se guarda un punto de control (estado del motor + memoria + lorebook). Toca **⑂** en una acción tuya del chat para **volver a antes de ese turno**: se crea una **rama nueva** y la anterior se conserva.
- Pantalla de ramas en árbol: cambiar de rama, renombrar y borrar (la rama actual no se borra). Máximo de puntos de control por rama en Ajustes → Ajustes detallados (60 por defecto).

### Exportar / importar partidas en ZIP (☰ → Mis partidas)
- **Exportar ZIP** por partida: se elige una carpeta una vez (permiso SAF, p. ej. Descargas). Dentro: `info.json`, `metadata.json`, `state.json`, `chat.json`, `characters.json`, `lorebook.json`, `memory.json`, `summary.json`, `vectors.json`, `config.json`, `branches.json` e `images/`. Sin claves de API.
- **Importar ZIP**: importa todo por defecto; se pueden desmarcar **ramas**, **imágenes** y **vectores**. Los mensajes del modelo y tus ediciones siempre se importan.
- Si la partida ya existe (mismo id o mismo nombre): **Reemplazar**, **Renombrar** (importa como «Nombre (2)») o **Exportar la actual y reemplazar**.

### Ajustes detallados y punto rojo
- Samplers por motor (temperatura, top-p, top-k, min-p, penalizaciones, semilla…). Un **punto rojo ●** marca las opciones que el modelo o el motor elegido **no usa** (p. ej. top-k con la API de OpenAI, MoE sin capas en GPU, LoRAs/escalador con Local Dream, prompt negativo con la API de imágenes, consolidación cada N turnos con la automática apagada). Toca el punto para ver por qué.

### Límites honestos de la v0.4.0
- **Stable Diffusion dentro de la app (NPU o CPU) no está hecho.** Local Dream es CC BY-NC 4.0 y el runtime QNN de Qualcomm es propietario, así que no se puede meter en una app AGPL. Se usa la API HTTP de Local Dream (app aparte). La opción «En el dispositivo» queda reservada en la interfaz y da un error claro.
- Local Dream tiene que estar abierto con un modelo cargado; Android puede cerrarlo en segundo plano. Generar imágenes a la vez que el modelo de texto en el teléfono puede quedarse sin RAM.
- Sin backend de ComfyUI todavía. El escalador solo es el *hires fix* de WebUI (no el `/upscale` de Local Dream). Las respuestas de imagen por URL (no `b64_json`) no se soportan.
- **Kokoro / sherpa-onnx dentro de la app no está hecho** (pesa cientos de MB y requiere módulo nativo). Se usa el TTS/STT de Android o un servidor HTTP (Kokoro-FastAPI, whisper.cpp server…). La calidad del TTS del sistema depende del motor instalado (Google, Samsung…).
- `vectors.json` es un marcador vacío (los vectores / RAG llegan en la Fase 4).
- Una partida de la v0.3 tiene puntos de control solo a partir de su siguiente turno.
- **No se probó en un teléfono real ni en el emulador.** Lo nuevo está cubierto con pruebas unitarias (`tests/v04.test.ts`: ZIP ida y vuelta, ramas, turnos de grupo, ajustes/punto rojo, constructores de peticiones de imagen y voz con servidores falsos) y la compilación de CI.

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
  game/               Fase 2: memory, lorebook, cards, cardBatch, consolidation, saves (lógica pura) + runner, controller, store; v0.4: branches, archive (ZIP), style; v0.5: worldInfo, cardExport, gameTools
  chat/               v0.3: modo Chat / Agente: tools (manifiestos), agent (bucle), transport (OpenAI/llama.rn), prompt, sessions; v0.4: group (chats de grupo)
  images/             v0.4: backends de imágenes (Local Dream, WebUI, OpenAI) y cola por partida; v0.4.1: Nightmare, apps.ts (paquetes) y orchestrator.ts
  voice/              v0.4: TTS (sistema / HTTP) y dictado (sistema / Whisper)
  rag/                v0.5: memoria vectorial (vectors.ts puro, embedder llama.rn / HTTP, service por partida)
  vn/                 v0.5: novela visual (emoción, sprites, biblioteca, VisualNovelView)
  sync/               v0.5: sincronización LAN (protocol.ts puro, server TCP, client)
  screens/            Wizard, Chat, ChatMode, Tools, Saves, Memory, Lorebook, Cards, Debug, BackendSettings, Settings, About, Branches, Style, ImageSettings, VoiceSettings
tools/                herramientas de ejemplo para el agente + formato (README.md)
tests/phase2.test.ts  pruebas unitarias de memoria, lorebook, cards, partidas y ganchos del motor
tests/phase3.test.ts  pruebas de cards en lote, manifiestos de herramientas, agente (servidor falso) y chats
tests/v04.test.ts     pruebas de la Fase 3: ZIP, ramas, chats de grupo, ajustes/punto rojo, imágenes y voz
tests/v041.test.ts    pruebas de la orquestación con Local Dream / Nightmare (simulaciones) y del backend de Nightmare
tests/v061.test.ts    pruebas de la v0.6.1: herramientas forzadas, /comandos, mapeo VRM, visemas, gestos y memoria de chats
tests/v070.test.ts    pruebas de la v0.7.0: paleta y migración, manifiesto / firma / sha256 del motor, bandera de carga y vuelta atrás, navegación
tests/v06.test.ts     pruebas de la Fase 5: director, compresión, copias, editor de lorebook, búsqueda de imágenes, agente, plugins, multijugador y temas
tests/v051.test.ts    pruebas de la v0.5.1: etiquetas del avatar en streaming y puerta de las herramientas
tests/v05.test.ts     pruebas de la Fase 4: World Info, RAG, herramientas, novela visual, exportar cards y protocolo de sincronización
  i18n/               es.ts, en.ts
  settings/           ajustes (AsyncStorage) y claves (SecureStore)
plugins/              plugins de Expo: firma del APK de release y <queries> de Android 11+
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
- **llama.rn** (MIT) y **llama.cpp** (MIT). **fflate** (MIT), **expo-speech-recognition** (MIT), **react-native-tcp-socket** (MIT).
- Los modelos de embeddings sugeridos se descargan de Hugging Face bajo sus propias licencias (multilingual-e5-small y nomic-embed-text: MIT / Apache-2.0; bge-m3: MIT).
- **Local Dream** y **Nightmare Mobile** (CC BY-NC 4.0) no se incluyen: solo se habla con sus servidores HTTP y se abren con su intent de arranque.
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

**v0.7.0 adds:**
- **Layla-style tabs**: Chats, Characters, Story, More and Settings replace the ☰ menu (everything is still reachable).
  - Settings are grouped into categories with icons: Model / engine, Memory, Images, Voice, Avatar, Tools, Appearance, Data / backups, Advanced / debug and About.
  - The character list is now a grid of avatar cards, and chats use clean bubbles with avatars.
- **Editable palette**:
  - The new default is purple + OLED black (`#000000`, `#8B5CF6` / `#A78BFA`).
  - Presets: the old gold/dark, light and midnight.
  - Custom palette (primary, secondary, background, surface, text, user/AI bubbles) with a picker or hex, a live preview and JSON import/export.
  - Users who never picked a theme move to the new default.
- **Updatable llama.cpp engine**:
  - A CI job builds llama.rn's native libraries from a llama.cpp tag and publishes them as a signed (Ed25519) and hashed `engine-*` release.
  - The app downloads, verifies and activates a build, which needs a restart.
  - On the next start a tiny model smoke-tests it. A failure or a crash rolls it back automatically, with an in-app notice.
  - The bundled engine and the last good build are always kept.
  - **Not tested on a phone yet.**

**v0.6.1 adds:**
- **Tool choice**: Auto / Required / This tool (OpenAI `tool_choice`; a call-only schema in JSON mode and on device), for chats and the game's research step.
- **Direct tool commands**: `/calc 2+2`, `/wiki Mérida` run a tool without the model. The result is kept in the chat, or used in the next narration in the game.
- Shortcuts from the "no tools" notice to ☰ → Tools and to install the examples.
- **3D VRM avatar** (three.js + @pixiv/three-vrm in a WebView, offline):
  - Expressions from `[expr:]` tags, gestures from `[anim:]` tags.
  - Idle breathing, blinking and gaze; mouth flaps while text streams, plus approximate text-based visemes during TTS.
  - A full-screen **companion mode** in Chat/Agent.
  - Per-card `.vrm`, or per game character (travels in the ZIP).
- **Persistent chat memory**:
  - User facts and per-character relationship facts, extracted every N messages and at the end of a chat (short JSON with a grammar, fine for 1B models), deduplicated and injected within a budget.
  - Can be edited, pinned, deleted or paused (also "don't remember this chat").
  - Included in the ZIP and LAN sync.
- **Honest limits:**
  - Nothing was tested on a phone; the 3D viewer was only verified in desktop Chrome with a sample VRM 1.0 model.
  - Lip sync is approximate.
  - Live2D is pending, and memory selection is keyword/recency based (no embeddings yet).
  - The chat-template/stop-token fix is on hold, per the user.

**v0.6.0 (Phase 5) adds:**
- **Director Mode** (on by default): a private ~1k-token plan (arcs, tensions, goals, next beats, secrets), refreshed every N turns and at turning points (new place / character / major event), injected only into the narration prompt within its budget, never shown except in Debug, saved in the game ZIP (`director.json`) and LAN sync.
- **Smart memory compression**: cross-layer dedupe, then an LLM rewrite near the budget keeping key facts; unsafe results (lost names, not shorter, empty) are rejected.
- **Advanced agent** in Chat/Agent: `make_plan`, persistent `task_memory` per chat, `delegate` to a helper sub-agent.
- **Full lorebook editor**: search, filters, bulk edit, duplicate, merge, activation preview, import/export.
- **Themes**: dark/light/midnight, accent colour, story text size and font, VN layouts.
- **Declarative plugins** (`docs/PLUGINS.md`): prompt hooks, /commands, panels; no code; imported disabled, enabled through a warning.
- **Basic LAN multiplayer**: one host and turn-taking players on the LAN sync server.
- **Local Dream / Nightmare over the LAN**: subnet discovery; RAM orchestration only when the server is local.
- **Automatic backups** with rotation.
- **Honest limits:** untested on a phone; director/compression cost extra model requests; multiplayer is turn-based polling without roles; backups only run while the app is open.

**v0.5.1 adds:**
- **Avatar driven by the model in real time**: the model writes hidden inline tags (`[expr:happy]`, `[expr:Name=angry]`, `[anim:nod]`, `[anim:Name=jump]`; gestures nod, shake, jump, tremble, bow, lean). They are parsed while streaming (tags split across chunks work), hidden from the text, and change the expression / play the gesture at once. 2D animation with RN's native Animated: expression crossfade, idle breathing, a talking bob while text streams, blinking (only if the pack has a `blink` / `eyes_closed` sprite) and gestures. The system prompt lists the expressions the sprite pack offers; with no tags the keyword classifier is used. Works in Visual Novel mode and in Chat/Agent (live header avatar + per-message expression). Can be turned off (nothing is added to the prompt). An `AvatarRenderer` interface is ready for Live2D/3D (not implemented).
- **Tools gated at creation, with a warning**: the "tools in game mode" and the Chat/Agent agent switches are chosen when the game/chat is created (plus a default in Settings). Turning them on always shows a warning (imported tools can run code and use the network; trust only what you install; extra model requests every turn) that must be confirmed; off is immediate. In an existing game the switch stays in ☰ → Vector memory / tools, with the same warning. Old, imported and synced games start with tools off.
- **Honest limits:** untested on a phone (typecheck, `tests/v051.test.ts`, CI build); blinking is a closed-eyes frame, not eyelid animation.

**v0.5.0 (Phase 4) adds:**
- **Vector memory / RAG** (☰ → Vector memory / tools): story chunks (per scene), lorebook and Macro memory are embedded; before each turn the most similar earlier moments are added to the prompt within a token budget, alongside the 3 memory layers. Embeddings run **on the phone** with llama.rn (a separate `embedding: true` context, optionally unloaded after each use and always released before Local Dream / Nightmare are opened) or through a **`/v1/embeddings`** server. Suggested downloads: multilingual-e5-small Q8_0 (132 MB), nomic-embed-text v1.5 Q4_K_M (84 MB), bge-m3 Q4_K_M (438 MB), or import a `.gguf`. Incremental per-game index in `vectors/<id>.json`, exported as `vectors.json` in the ZIP.
- **Advanced World Info**: regex keys, secondary keys (AND any/all, NOT any/all), recursion with a depth limit, seeded probability, sticky/cooldown, inclusion groups with weights, insertion position before/after/end (new `getPromptSuffix` engine hook). SillyTavern World Info import/export; card books keep these fields.
- **Tools in game mode** (toggle): a short research step before each narration with the built-in `search_story_memory` and `lookup_lorebook` tools (plus installed tools if enabled); also offered in Chat/Agent mode.
- **Visual Novel mode** (☰ → Visual Novel): background per place, sprite of the speaking character with an expression from a keyword emotion classifier (es/en, SillyTavern's 28 names with fallbacks), dialogue box. Sprite packs from ZIP or folder; backgrounds and avatars per game (in the ZIP); card avatars (PNG cards keep their image) shown in Cards, Chat/Agent and the VN.
- **Character Card editor**: every V2/V3 field, the card's lorebook and avatar; export to V2 JSON, V3 JSON or PNG (`chara` + `ccv3` chunks).
- **LAN sync (experimental)**: one phone hosts (address + 6-digit pairing code → session token, private addresses only, lockout after 5 wrong codes); the other compares and syncs saves as game ZIPs with push/pull and conflict choices (mine / theirs / both / skip), and can merge the other device's current cards and lorebook.
- **Honest limits:** untested on a phone (typecheck, unit tests in `tests/v05.test.ts` and the CI build only); the sync server uses `react-native-tcp-socket`, a legacy native module running through RN's interop layer, no HTTPS, keep the host screen on; chats and settings are not synced; sprite emotions come from a keyword classifier, not the LLM; the VN view shows narrations only.

**v0.4.1 adds:**
- **Nightmare Mobile** (`com.abrah.nightmare`) as an image backend. It is not Local Dream's API: it has its own local API on port **8820** (off by default, Bearer token, Settings → Advanced → API → Listen on the local network) with an Automatic1111 layer (`/sdapi/v1/txt2img`, `sd-models`, `progress`; `/info` without token). Checkpoint and progress are supported; `<lora:>` tags and hires fix are not.
- **Automatic orchestration** when Local Dream / Nightmare run on the same phone and the text model is on-device: free the llama.rn model, open the app with its real launch intent if its server doesn't answer, poll it until a timeout, generate, try to return, and reload the text model (next turn or right away). Optional Local Dream host-mode control (port 8808, `/select`) to load a model without touching the app. `<queries>` for both packages via `plugins/withPackageQueries.js`. Clear errors for not installed (with the official download page), server timeout, model load failure and failed reload.
- **Limits:** neither app exports an intent to start its server or load a model; returning to Waidrin may be blocked by Android's background-activity rules; tested only with mocks (`tests/v041.test.ts`), not on a phone.

**v0.4.0 (Phase 3) adds:**
- **Fix:** no gender/race buttons when the AI creates the protagonist; the app uses "human" and tells the model to choose the gender.
- **Images** (☰ → Images) with a pluggable backend: **Local Dream** (SD 1.5/SDXL on the Snapdragon NPU, through its backend server at `http://127.0.0.1:8081` on the same phone; models and LoRAs are imported in Local Dream), **WebUI** (A1111/Forge `/sdapi/v1/txt2img` with checkpoint, LoRAs and hires-fix upscaler) or an **OpenAI-compatible images API**. Optional automatic images for new places/characters (serial queue) plus manual 🖼; images are stored with the save.
- **Group chats** in Chat/Agent mode: several cards with round-robin, everyone, by-mention or manual turns; each character sees its own lines as its own.
- **Voice**: read aloud (🔊, optional auto-read) with Android system TTS or an OpenAI-compatible `/v1/audio/speech` server such as Kokoro-FastAPI; dictation (🎤) with the system recognizer or a Whisper `/v1/audio/transcriptions` server.
- **Per-game style** (tone, length, POV, tense, dialogue, free instructions) injected through the `getNarrationStyle` engine hook.
- **Branches / time travel**: a checkpoint after every turn; ⑂ on one of your actions goes back to before it on a new branch; branch tree screen (switch, rename, delete).
- **ZIP export/import** (`info`, `metadata`, `state`, `chat`, `characters`, `lorebook`, `memory`, `summary`, `vectors`, `config`, `branches` JSON + `images/`, no API keys). Import takes everything by default (branches, images and vectors can be unchecked); on a conflict: Replace / Rename / Export current then replace.
- **Detailed settings** (samplers per backend, checkpoints, export folder) with a **red dot ●** on options the selected model/backend doesn't use.
- **Honest limits:** no Stable Diffusion inside the app (Local Dream is CC BY-NC and QNN is proprietary; the "On device" image option is reserved and reports that it's unavailable); no in-app Kokoro/sherpa-onnx (system or HTTP voice instead); no ComfyUI backend or Local Dream upscale yet; `vectors.json` is a placeholder until Phase 4; not tested on a real phone or emulator, only unit tests (`tests/v04.test.ts`) and the CI build.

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
