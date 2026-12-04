# Motor llama.cpp actualizable desde la app (v0.7.0)

## Estado en la v0.7.0: implementado, **sin probar todavía en el teléfono**
- **CI** — `.github/workflows/engine.yml` (manual, entrada `llamacpp_ref`, p. ej. `b10256`; `hexagon` opcional):
  1. Clona llama.rn en la **misma versión** que la app (0.12.9), mueve `third_party/llama.cpp` al tag y ejecuta su `bootstrap.sh` (aplica los parches de llama.rn; si un tag no los acepta, el job falla y no se publica nada).
  2. Si se pide, descarga el Hexagon SDK 6.4.0.2 y compila las `libggml-htp-v73/v75/v79/v81.so`.
  3. Compila los núcleos `librnllama_<variante>.so` (arm64, NDK 27.3, mismas banderas que `build-android.sh`).
  4. Los copia sobre `node_modules/llama.rn` y compila **el APK** (`expo prebuild` + `assembleRelease`). Así los envoltorios `librnllama_jni_<variante>.so` salen con el mismo NDK, React Native 0.83 y encabezados JSI que la app.
  5. Saca del APK los `.so` de `lib/arm64-v8a/` y las HTP de `assets/ggml-hexagon/`, descarga `stories260K.gguf` (≈1 MB, ggml-org/models) para la prueba de humo, y genera `manifest.json` (sha256 y tamaño de cada archivo por variante, versiones de llama.rn / RN, commit de llama.cpp) firmado con **Ed25519** (`manifest.sig`, secreto `ENGINE_SIGNING_KEY`; la clave pública está en `src/engine/publicKey.ts`).
  6. Publica una prerelease `engine-<tag>` con los archivos sueltos.
- **Parche a llama.rn** (`patches/llama.rn+0.12.9.patch`, `patch-package` en `postinstall`): `WaidrinEngine.java` (nuevo) y un gancho de 8 líneas comentado en `RNLlama.loadNative()`.
  - Estado en `files/engines/`: `active.txt`, `good.txt`, `broken.txt`, `loading.txt`, `rollback.txt`, `loaded.txt`.
  - Antes de cargar una versión **no verificada** escribe `loading.txt` (con `fsync`). Si al arrancar sigue ahí, el proceso anterior murió: la marca como rota, escribe `rollback.txt` y vuelve a la última buena o a la incluida.
  - Carga el núcleo por ruta absoluta (`System.load`) y luego el envoltorio, cuyo `DT_NEEDED` se resuelve al núcleo ya cargado. Si la variante es Hexagon y trae HTP, `ADSP_LIBRARY_PATH` apunta a esa carpeta.
  - Si falla antes de cargar el núcleo, sigue con el motor incluido en el mismo arranque; si falla después, llama.rn no queda disponible en esa sesión y el siguiente arranque usa el incluido (no se mezclan dos motores en un proceso).
- **App** (`src/engine/`):
  - `state.ts` tiene la lógica pura y probada: manifiesto, compatibilidad, variante, catálogo, decisiones de humo / vuelta atrás, poda y reinicio pendiente.
  - `verify.ts` hace la firma (tweetnacl) y el sha256 por bloques (@noble/hashes).
  - `manager.ts` se encarga de descargar, verificar, activar, borrar y hacer la prueba de humo.
- **Ajustes → Modelo / motor → Motor llama.cpp → Versiones del motor:** buscar, «Descargar y verificar», «Usar este motor», «Usar el motor incluido», borrar las que no son la seleccionada ni la última buena, y aviso de **reinicio obligatorio** con «Reiniciar ahora».
  - El reinicio lo hace el módulo local `modules/waidrin-restart`, con una actividad en otro proceso, como ProcessPhoenix. Si no logra reabrir la app, se pide abrirla a mano.
- **Prueba de humo:** al arrancar con una versión nueva sin verificar, antes de cualquier otro uso de llama.rn, se carga `stories260K.gguf` (n_ctx 256, CPU) y se generan 8 tokens.
  - Si sale bien, la versión pasa a `good.txt`.
  - Si falla, se marca rota y se vuelve atrás. Si la app se cierra de golpe, la vuelta atrás la hace el parche nativo en el siguiente arranque.
  - El aviso aparece como banner dentro de la app (no es una notificación del sistema).
- **Descarga:** solo se baja la variante que este teléfono ya usa (según `loaded.txt`) o la siguiente compatible, no las 6.

### Lo que falta comprobar (honesto)
- Nada de esto se ha ejecutado aún en el Nubia: `System.load` desde `files/` en Android 16, el reinicio y la vuelta atrás tras un cierre real.
- La variante Hexagon descargada (FastRPC desde una carpeta distinta) no está probada. La prueba de humo usa CPU, así que no detecta un fallo exclusivo del NPU.
- Primera publicación: `engine-b10256` (el mismo llama.cpp que trae el APK) para validar la tubería. Los tags más nuevos dependen de que los parches de llama.rn 0.12.9 apliquen.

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

## Diseño original (v0.6.1; lo implementado arriba sigue este plan, pero usa archivos en lugar de SharedPreferences)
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
