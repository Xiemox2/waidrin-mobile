# Plugins de Waidrin Mobile (v0.6)

Un plugin es **un archivo JSON declarativo**. No ejecuta código, no usa la red y no tiene partes nativas. Puede añadir tres cosas:

| Qué | Dónde se usa |
| --- | --- |
| `hooks.narration` | texto añadido al prompt de narración de la partida |
| `hooks.chat` | texto añadido al prompt de sistema de Chat / Agente |
| `commands` | `/nombre argumentos` escrito en la partida o en un chat se sustituye por la plantilla |
| `panels` | páginas de texto de solo lectura en ☰ → Plugins |

## Seguridad
- Los plugins importados (o actualizados) **empiezan desactivados**. Para activarlos hay que confirmar una advertencia, igual que con las herramientas.
- Un manifiesto con las claves `code`, `script`, `js`, `implementation`, `native`, `url` o `endpoint` se rechaza.
- Límites: 2000 caracteres por hook, 12 comandos (plantillas de 1500), 6 paneles (6000), archivo de 64 KB como máximo.
- Marcadores permitidos en el texto: `{{args}}` (solo en comandos), `{{world}}`, `{{protagonist}}`, `{{location}}`, `{{turn}}`, `{{user}}`. Los demás se quedan tal cual.

## Formato
```json
{
  "format": "waidrin-plugin",
  "formatVersion": 1,
  "id": "recap-and-mood",
  "name": "Recap & mood",
  "version": "1.0.0",
  "author": "Tú",
  "description": "Qué hace",
  "hooks": { "narration": "…", "chat": "…" },
  "commands": [{ "name": "recap", "description": "…", "template": "… {{args}}", "target": "game" }],
  "panels": [{ "id": "help", "title": "Ayuda", "content": "Mundo: {{world}}" }]
}
```
`target` puede ser `game`, `chat` o `both` (este último es el valor por defecto). Hay un ejemplo completo en [plugins/example-recap.json](plugins/example-recap.json), y también se puede instalar desde la app con el botón «Añadir el plugin de ejemplo».
