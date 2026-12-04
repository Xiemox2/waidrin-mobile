# Motor llama.cpp actualizable desde la app — análisis y diseño (primer punto de la Fase 6)

Estado en la v0.6.1:
- El motor (llama.cpp dentro de llama.rn 0.12.9) se actualiza **con cada APK**.
- Ajustes → «Motor en el teléfono» muestra el build activo y busca versiones nuevas en GitHub Releases.
- El cambio de motor dentro de la app con vuelta atrás **no está implementado**. Abajo se explica por qué y cómo se hará.

## Qué hace hoy llama.rn 0.12.9 (revisado en `node_modules/llama.rn`)
- **Variantes de CPU:** trae varias bibliotecas ya compiladas en `android/src/main/jniLibs/arm64-v8a/`: `librnllama.so`, `librnllama_v8.so`, `…_v8_2.so`, `…_v8_2_dotprod.so`, `…_v8_2_i8mm.so`, `…_v8_2_dotprod_i8mm.so` y `…_v8_2_dotprod_i8mm_hexagon_opencl.so`.
- **Carga:** `RNLlama.loadNative()` (Java) elige una según `/proc/cpuinfo` y la carga con `System.loadLibrary(...)`, que solo busca dentro del APK.
- **Hexagon:** las bibliotecas HTP (`libggml-htp-v*.so`) se **extraen de los assets a una carpeta privada** y se fija `ADSP_LIBRARY_PATH`. Es decir, llama.rn ya usa código nativo que vive fuera del APK.
- **Enlace con JS:** la API JS de llama.rn habla con la biblioteca por JSI. El contrato JS↔nativo depende de la versión de llama.rn, no de la de llama.cpp.

## ¿Es viable cambiar el motor en tiempo de ejecución? Sí, con condiciones
1. **Cargar un .so descargado:** Android permite `System.load("/data/data/<app>/files/engines/<v>/librnllama_….so")` desde la carpeta privada de la app.
   - La restricción W^X de Android 10+ prohíbe **ejecutar binarios** (`execve`) desde la carpeta de la app, no cargar bibliotecas con `dlopen`.
   - Hay que confirmarlo en el Nubia (Android 16) antes de construir todo.
2. **ABI:** la biblioteca descargada debe compilarse:
   - con **la misma versión de llama.rn** que el APK (mismo contrato JSI);
   - con el **mismo NDK / libc++** y contra los encabezados JSI de **React Native 0.83**.

   Solo cambia el submódulo llama.cpp. Si un tag nuevo de llama.cpp rompe el código C++ de llama.rn, no compila y simplemente no se publica.
3. **No se puede descargar una biblioteca ya cargada:** cambiar de motor exige **reiniciar la app** (se avisa y se reinicia).
4. **La carga es nativa y ocurre antes del JS:** hace falta un **parche mínimo a llama.rn** (`patch-package`, comentado) para que `loadNative()` lea en SharedPreferences qué motor usar y llame a `System.load(rutaAbsoluta)` en vez de `loadLibrary`. Si no hay motor elegido, se usa el incluido en el APK.
5. **Distribución:** la política de Google Play prohíbe descargar código ejecutable, pero la app se distribuye por GitHub (sideload), así que no aplica. Aun así, todo va **firmado**.

## Diseño
- **CI** (job manual `engine.yml`):
  - Recibe un tag de llama.cpp. Hace checkout de llama.rn 0.12.9, mueve su submódulo llama.cpp a ese tag y compila las variantes arm64 con el NDK del proyecto (la de Hexagon solo si está el Hexagon SDK).
  - Publica en una release `engine-llamacpp-bNNNN` un ZIP con las `.so` y un `manifest.json`: versión, commit de llama.cpp, versión de llama.rn, NDK, RN, sha256 de cada archivo y firma Ed25519 del manifiesto con una clave en los secretos del repo.
- **App:**
  1. **Lista e instalación:** Ajustes → Motor lista las versiones compatibles (misma versión de llama.rn y de RN), descarga, verifica el sha256 y la firma (clave pública en la app) y guarda en `files/engines/<build>/`.
  2. **Bandera antes de cargar:** al elegir un motor se guarda `engine.pending=<build>` y la app se reinicia. Antes del `System.load`, el parche escribe `engine.loading=<build>` en SharedPreferences (con `commit()`, síncrono).
  3. **Prueba de humo:** después del arranque se carga un modelo diminuto incluido (`stories260K.gguf`, unos 1 MB), se tokeniza y se generan unos tokens.
     - Si va bien: `engine.good=<build>` y se borra `engine.loading`.
     - Si falla: se marca como roto, se vuelve al anterior y se reinicia.
  4. **Vuelta atrás automática:** si la app arranca y encuentra `engine.loading` todavía puesto (el proceso murió al cargar o en la prueba), marca esa versión como **rota**, vuelve a la última buena (o a la del APK) y muestra un aviso con el motivo.
  5. **Conservación:** siempre se guardan el motor del APK y el último bueno; los demás se pueden borrar.
  6. **Ajustes:** muestran el motor activo (build y commit de llama.cpp), los instalados (✓ bueno / ✗ roto) y un selector.
- **Hexagon:**
  - La variante `hexagon_opencl` y las `libggml-htp-v81.so` se descargan juntas y `ADSP_LIBRARY_PATH` apunta a la carpeta de la versión.
  - Como el DSP las carga por FastRPC (PD sin firmar, como hoy), en principio funcionan, pero **hay que probarlo en el SM8850**.

## Alternativa (ya disponible) y su límite
- **Actualizar el APK:** «Buscar actualizaciones de la app» compara con la última release de GitHub y abre su página. Cada APK trae su llama.cpp.
- **Volver atrás instalando el APK anterior:** Android **no deja instalar una versión más vieja** encima (versionCode menor) sin desinstalar, y desinstalar borra los datos.
  - Por eso, antes de una actualización conviene exportar las partidas o tener activas las copias automáticas (☰ → Partidas).
  - Esta limitación es la razón principal para hacer el cambio de motor dentro de la app en la Fase 6.

## Riesgos y pendientes
- **No se ha probado nada de esto en el teléfono.** Lo primero de la Fase 6 es una prueba de concepto: un `System.load` de un `librnllama_v8_2_dotprod_i8mm.so` copiado a `files/`, en el Nubia.
- **Compilación en CI:** compilar llama.rn para Android en CI tarda (estimación: 30-60 min por motor).
- **Cambios de llama.cpp que rompan llama.rn:** algunos tags de llama.cpp cambian la API interna que usa llama.rn. Esos tags no se pueden ofrecer hasta que salga una llama.rn nueva, y una llama.rn nueva implica un APK nuevo.
