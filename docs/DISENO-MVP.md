# Diseño MVP — Alexa → Chief (+ Linxis)

Diseño actualizado. Carlos, 2026-12-20, Lima.

Fork de [debs-obrien/alexa-grok-bot-skill](https://github.com/debs-obrien/alexa-grok-bot-skill). Este documento describe el Worker y la skill privada.

English twin: [DISENO-MVP.en.md](./DISENO-MVP.en.md).

## Piezas

- Skill de Alexa en **Development**. Invocación: **Chief**.
- Este Cloudflare Worker.
- Rutinas con webhook en los bots activos: Chief por defecto y Linxis con prefijo. Otros bots activos entran solo si su webhook está en el mapa de entorno.
- Acuse hablado inmediato. Voice Monkey puede leer un aviso corto si sus variables están configuradas. El detalle queda en el chat.

## Frases de lanzamiento (Amazon)

`abre`, `lanza`, `empieza`, `pregunta a`, `dile a`, `pídele a` + Chief.

No usar «despierta»: Amazon no la ofrece como frase de lanzamiento.

## Ejemplos

- «Alexa, dile a Chief qué hay para hoy» → Chief
- «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar» → Linxis
- «Alexa, pregunta a Chief que Lingxis: qué hay listo para revisar» → Linxis
- «Alexa, pide a Chief que ponga la música del robot» → estación de música

## Enrutado

Por defecto, Chief.

Dentro de la consulta:

- `que Linxis: <pedido>` o `que Linxis <pedido>` → Linxis
- `que Lingxis: <pedido>` o `que Lingxis <pedido>` → Linxis
- `que <Bot>: <pedido>` o `que <Bot> <pedido>` → ese bot, solo si está en el mapa de entorno

Un prefijo que no coincide con un bot activo se queda en Chief, con la frase completa.

Mapa bot → secretos del webhook. Los secretos no van al repositorio.

Variables:

- Chief: `CHIEF_WEBHOOK_URL` / `CHIEF_WEBHOOK_KEY`, o el par legado `COS_WEBHOOK_URL` / `COS_WEBHOOK_KEY`
- Linxis: `LINXIS_WEBHOOK_URL` / `LINXIS_WEBHOOK_KEY`
- Otros bots: `BOT_WEBHOOKS_JSON` o pares `<BOT>_WEBHOOK_URL` / `<BOT>_WEBHOOK_KEY`

## Lo hablado

Acuse: `Listo, <Bot> ya está en eso.`

Bienvenida, ayuda, error de enlace y despedida van en español.

El payload de wake lleva `mode: "read-only"`. Temas sensibles (salud, dinero, familia, RR. HH.): solo chat, sin voz en alto.

Voice Monkey es opcional (`VOICE_MONKEY_URL`, `VOICE_MONKEY_TOKEN`, `VOICE_MONKEY_DEVICE`). El Worker dispara el aviso y no espera esa llamada, para no pasar el límite de ~8 s de Alexa.

## Estación de música — Plan A

El puente `grok-bot-robot` corre en una VM sin Bluetooth. El ESP32-S3 del robot solo tiene BLE, sin A2DP. Plan A usa esta skill para que el Echo Dot reproduzca audio del puente por HTTPS con Alexa AudioPlayer. No hay Bluetooth en este camino.

`PlayRobotAudioIntent` pide al puente la URL actual. `ROBOT_BRIDGE_URL` es la URL HTTPS de esa consulta. El Worker manda `Authorization: Bearer <ROBOT_BRIDGE_TOKEN>` si hay token, y `CF-Access-Client-Id` / `CF-Access-Client-Secret` si están configurados. Puede añadir `q` con lo que se pidió (música, cuento).

Respuesta del puente:

```json
{ "url": "https://<origen-del-puente>/...", "token": "<opcional>" }
```

El Worker solo acepta `url` con esquema `https` y el mismo origen que `ROBOT_BRIDGE_URL`. Cualquier otra URL se rechaza con un mensaje hablado. Alexa recibe `AudioPlayer.Play` con `playBehavior: REPLACE_ALL`, `offsetInMilliseconds: 0` y un token igual a esa URL validada.

Pausa, parar y cancelar devuelven `AudioPlayer.Stop`. Reanudar usa el token y el offset de `AudioPlayer` si el token sigue siendo una URL HTTPS del origen del puente; si no, vuelve a pedir la URL al puente.

Los eventos `AudioPlayer.PlaybackStarted`, `PlaybackFinished`, `PlaybackStopped`, `PlaybackNearlyFinished` y `PlaybackFailed` responden 200 con un cuerpo Alexa vacío válido.

## Estación de música — Plan B (respaldo, fuera de este código)

Un celular viejo en casa recibe el audio del puente por internet y lo pasa al Echo Dot por Bluetooth. Este repositorio no implementa Plan B.

## Fuera del MVP

- Conversación de voz continua.
- Publicar la skill.
- YouTube Music.
- Enviar, comprar o borrar por voz.
- Código de Plan B.

## Checklist de construcción

1. Webhooks en Chief, Linxis y cualquier otro bot activo del mapa.
2. Secretos del Worker.
3. Modelo de interacción, incluido `es-ES` y la interfaz AudioPlayer.
4. Publicar el Worker en Cloudflare.
5. Prueba en el Echo: «Alexa, dile a Chief qué hay para hoy».
   Deberías oír: «Listo, Chief ya está en eso.»
