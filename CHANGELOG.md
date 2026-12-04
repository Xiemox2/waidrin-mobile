# Changelog

Roadmap creado por Xiemox2 (y detallado con Grok). Toda la aplicación fue compilada y desarrollada por Hern, un Grok Bot, para Xiemox2.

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
