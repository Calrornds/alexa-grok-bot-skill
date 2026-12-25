# Diseño MVP: Alexa y Chief, con Linxis y Groki

Diseño actualizado. Carlos, 2026-12-22, Lima.

Fork de [debs-obrien/alexa-grok-bot-skill](https://github.com/debs-obrien/alexa-grok-bot-skill). Este documento describe el servicio en Cloudflare y la skill privada, tal como se instalan y se usan.

Versión en inglés: [DISENO-MVP.en.md](./DISENO-MVP.en.md). Inicio rápido: [README.md](../README.md).

## Índice

- [Piezas](#piezas)
- [Frases de lanzamiento](#frases-de-lanzamiento-amazon)
- [Ejemplos](#ejemplos)
- [Enrutado](#enrutado)
- [Lo hablado](#lo-hablado)
- [Voice Monkey](#voice-monkey)
- [Estación de música, Plan A](#estación-de-música-plan-a)
- [Controles de audio](#controles-de-audio)
- [Estación de música, Plan B](#estación-de-música-plan-b-respaldo-fuera-de-este-código)
- [Checklist de construcción](#checklist-de-construcción)
- [Fuera del MVP](#fuera-del-mvp)
- [Pendiente](#pendiente)

## Piezas

- Dos skills de Alexa en **Development**, servidas por el mismo Worker. La skill de bots usa la invocación **Chief** (`chief`) y `POST /alexa`. La skill de Groki usa la invocación **mi groki** y `POST /alexa-groki`, con paquete `skill-package-groki/`.
- Idiomas del paquete: `es-ES`, `en-US` y `en-GB`. Aunque el Echo esté en inglés, las frases de esta skill salen en español.
- Audio Player activado en la skill, para que el Echo reproduzca audio.
- Este servicio en Cloudflare.
- Rutinas con webhook, la dirección a la que el bot recibe el aviso, en Chief y, si lo configuras, en Linxis. Otros bots entran cuando pones su URL de webhook.
- Acuse hablado inmediato. Voice Monkey puede leer ese acuse si sus tres variables están configuradas. El detalle queda en el chat.

## Frases de lanzamiento (Amazon)

`abre`, `lanza`, `empieza`, `pregunta a`, `dile a`, `pídele a` + Chief.

No uses «despierta»: Amazon no la ofrece como frase de lanzamiento.

## Ejemplos

- «Alexa, dile a Chief qué hay para hoy»: Chief
- «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar»: Linxis
- «Alexa, pregunta a Chief que Lingxis: qué hay listo para revisar»: Linxis
- «Alexa, pide a Chief que ponga la música del robot»: estación de música
- «Alexa, abre mi groki»: skill de Groki

## Enrutado

Por defecto, Chief.

El servicio lee el prefijo al inicio del pedido, con `que` sin tilde. Si dices `qué Linxis: …`, el pedido entero va a Chief.

Dentro de la consulta:

- `que Linxis: <pedido>` o `que Linxis <pedido>`: Linxis
- `que Lingxis: <pedido>` o `que Lingxis <pedido>`: Linxis
- `que <Bot>: <pedido>` o `que <Bot> <pedido>`: ese bot, solo si está configurado

Si el prefijo coincide, el bot recibe solo el resto del pedido. Si dices el prefijo y nada más, Alexa pregunta «¿Qué le pido a Chief?», aunque hayas nombrado a Linxis.

Un prefijo que no coincide con un bot configurado se queda en Chief, con la frase completa.

Chief y Linxis siempre están en la lista, aunque falte su webhook. En producción, si falta la URL del bot elegido, Alexa dice «No pude enlazar con el bot. Prueba otra vez desde la app.»

Los secretos no van al repositorio. Qué secreto usa cada bot:

Variables:

- Chief: `CHIEF_WEBHOOK_URL` / `CHIEF_WEBHOOK_KEY`, o el par anterior `COS_WEBHOOK_URL` / `COS_WEBHOOK_KEY`
- Linxis: `LINXIS_WEBHOOK_URL` / `LINXIS_WEBHOOK_KEY`
- Otros bots: pares `<BOT>_WEBHOOK_URL` / `<BOT>_WEBHOOK_KEY`, por ejemplo `NEMO_WEBHOOK_URL`. El nombre hablado sale de ese prefijo.
- O `BOT_WEBHOOKS_JSON`, con `url`, `key` y, si hace falta, `aliases`

## Lo hablado

Acuse: `Listo, <Bot> ya está en eso.`

Bienvenida: `Chief aquí. ¿Qué necesitas?`

Ayuda: `Di un pedido para Chief. Para Linxis, empieza con que Linxis. Para música o un cuento del robot, pide que lo ponga.`

Si no se entiende: `No te entendí. Pide algo a Chief, o pide música del robot.`

Si el webhook falla: `No pude enlazar con el bot. Prueba otra vez desde la app.`

El pedido que recibe el bot lleva `mode: "read-only"`. El bot tiene que consultar y responder en el chat. Cualquier envío, borrado, compra o cambio pide confirmación en el chat.

Si el pedido menciona salud, medicina, dinero, banco, familia o recursos humanos, Alexa igual dice el acuse. El aviso de Voice Monkey no se envía. La regla de no leer el detalle en voz alta va en el texto que recibe el bot.

## Voice Monkey

Voice Monkey es opcional. Hacen falta las tres variables: `VOICE_MONKEY_URL`, `VOICE_MONKEY_TOKEN` y `VOICE_MONKEY_DEVICE`.

Tras un acuse correcto, el servicio pide a Voice Monkey que lea ese mismo acuse y no espera la respuesta, para no pasar el límite de unos 8 segundos de Alexa.

## Skill de Groki

`POST /alexa-groki` verifica la firma de Alexa y compara el applicationId con `ALEXA_GROKI_SKILL_ID`. Si esa variable falta en producción, rechaza todo. Un pedido de la skill de bots no entra en `/alexa-groki`, ni uno de Groki en `/alexa`, cuando los dos IDs están configurados y son distintos.

La skill de Groki no llama `wakeBot` ni ningún webhook de bot. El nombre hablado puede ser `groki`, `groky`, `groqui`, `grokibot` o «el robot».

Jukebox: las frases de canción consultan la URL completa de `ROBOT_BRIDGE_URL` (`GET /alexa/canciones`) con `q` y `bailar=1`. Un cuento consulta la misma URL sin `bailar`. Reanudar tampoco añade `bailar`. Las reglas de HTTPS y mismo origen no cambian.

Control, dormir, despertar y misión usan `POST /alexa/accion` en el origen de `ROBOT_BRIDGE_URL`, con el cuerpo del contrato (`saludar`, `bailar`, `sentarse`, `foto`, `cara` + `emocion`, `dormir`, `despertar`, `mision`). Dormir y misión responden `outputSpeech` SSML.

«Buenos días» a secas en esta skill dispara `despertar`. En la skill de bots, «buenos días» sigue yendo a Chief.

Juegos por turnos, solo en `/alexa-groki`: Simón dice, trivia y búsqueda del tesoro. El estado mínimo (`juego`, `turno`, `puntaje`, `pista`) vuelve en `sessionAttributes`. Simón dice y trivia usan `POST /alexa/juego`. El tesoro usa `POST /alexa/tesoro` cuando el niño dice «listo». Las preguntas de Los Thitos son de historia general: este repositorio no tiene datos públicos de esa familia.

## Estación de música, Plan A

El puente `grok-bot-robot` corre en una máquina virtual sin Bluetooth. El ESP32-S3 del robot solo tiene Bluetooth de bajo consumo, no audio Bluetooth clásico. Plan A usa esta skill para que el Echo Dot reproduzca audio del puente por HTTPS. Alexa usa Audio Player para esa reproducción. No hay Bluetooth en este camino.

Al pedir música o un cuento, el servicio consulta `ROBOT_BRIDGE_URL`. Esa URL tiene que ser HTTPS. Si hay `ROBOT_BRIDGE_TOKEN`, manda `Authorization: Bearer <ROBOT_BRIDGE_TOKEN>`. Si están configurados, manda también `CF-Access-Client-Id` y `CF-Access-Client-Secret`. Añade `q` con lo que dijiste, por ejemplo música o cuento.

Respuesta del puente:

```json
{ "url": "https://<origen-del-puente>/...", "token": "<opcional>" }
```

Solo se acepta `url` HTTPS del mismo sitio web que `ROBOT_BRIDGE_URL`. Cualquier otra URL se rechaza y Alexa dice «Esa URL de audio no es válida.» Si el puente no responde, Alexa dice «No pude obtener el audio del puente.»

Si la URL vale, Alexa recibe la orden de reproducir, reemplaza lo que estuviera sonando, empieza en el milisegundo 0 y guarda esa misma URL como marca de la pista. El `token` opcional del puente no se usa para la reproducción.

## Controles de audio

Pausa, parar y cancelar detienen la reproducción. Alexa no dice nada.

Reanudar usa la marca y el punto donde iba el audio, si esa marca sigue siendo una URL HTTPS del mismo sitio web que el puente. Si no, vuelve a pedir la URL al puente y retoma en ese mismo punto. Si tampoco puede, Alexa dice «No hay audio para reanudar.»

Los avisos de Alexa de que el audio empezó, terminó, se detuvo, está por terminar o falló reciben una respuesta vacía válida. Esta skill no encadena la pista siguiente.

## Estación de música, Plan B (respaldo, fuera de este código)

Un celular viejo en casa recibe el audio del puente por internet y lo pasa al Echo Dot por Bluetooth. Este repositorio no implementa Plan B.

## Checklist de construcción

1. Crea los webhooks de Chief y, si los vas a usar, de Linxis y de cualquier otro bot.
2. Guarda los secretos del servicio y pon `SKILL_APPLICATION_ID` en `wrangler.toml`. Para Groki, pon también `ALEXA_GROKI_SKILL_ID`.
3. Pega el modelo de interacción, incluido `es-ES`, y activa Audio Player.
4. Publica el servicio en Cloudflare y, en la consola de Alexa, en Endpoint, HTTPS, pega `https://<tu-worker>.<tu-subdominio>.workers.dev/alexa`.
5. En la pestaña Test, escribe «dile a Chief qué hay para hoy».
   Deberías oír: «Listo, Chief ya está en eso.»
6. En el Echo, di «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar».
   Deberías oír: «Listo, Linxis ya está en eso.»
7. Si configuraste el puente, di «Alexa, pide a Chief que ponga la música del robot».
   Deberías oír el audio en el Echo. Pausa y reanuda para comprobar los controles.

## Fuera del MVP

- Conversación de voz continua.
- Publicar la skill.
- YouTube Music.
- Enviar, comprar o borrar por voz.
- Código de Plan B.

## Pendiente

Este repositorio no incluye el puente del robot. La reproducción en el Echo solo funciona si ese servicio responde en `ROBOT_BRIDGE_URL` con una URL HTTPS del mismo sitio web.
