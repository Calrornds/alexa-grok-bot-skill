# Diseño MVP: Alexa y Chief, con Linxis y Groki

Diseño actualizado. Carlos, 2026-12-30, Lima.

Fork de [debs-obrien/alexa-grok-bot-skill](https://github.com/debs-obrien/alexa-grok-bot-skill). Este documento describe el servicio en Cloudflare y las skills privadas, tal como se instalan y se usan.

Versión en inglés: [DISENO-MVP.en.md](./DISENO-MVP.en.md). Inicio rápido: [README.md](../README.md).

## Índice

- [Piezas](#piezas)
- [Frases de lanzamiento](#frases-de-lanzamiento-amazon)
- [Ejemplos](#ejemplos)
- [Enrutado](#enrutado)
- [Lo hablado](#lo-hablado)
- [Voice Monkey](#voice-monkey)
- [Skill de Groki](#skill-de-groki)
- [Cuentos escritos de Groki](#cuentos-escritos-de-groki)
- [Aviso y pedido a Groki](#aviso-y-pedido-a-groki)
- [Juegos de Groki](#juegos-de-groki)
- [Actividades compartidas](#actividades-compartidas)
- [Conversación de Groki](#conversación-de-groki)
- [Pausa de Groki](#pausa-de-groki)
- [Estación de música, Plan A](#estación-de-música-plan-a)
- [Controles de audio](#controles-de-audio)
- [Estación de música, Plan B](#estación-de-música-plan-b-respaldo-fuera-de-este-código)
- [Checklist de construcción](#checklist-de-construcción)
- [Fuera del MVP](#fuera-del-mvp)
- [Pendiente](#pendiente)

## Piezas

- Dos skills de Alexa en **Development**, servidas por el mismo servicio. La skill de bots usa la invocación **Chief** (`chief`) y `POST /alexa`. La skill de Groki usa la invocación **mi groki** y `POST /alexa-groki`, con paquete `skill-package-groki/`.
- Idiomas del paquete de bots: `es-ES`, `en-US` y `en-GB`. El paquete de Groki en este repositorio solo trae `es-ES`. En la skill de bots, aunque el Echo esté en inglés, las frases salen en español.
- Audio Player activado en cada skill, para que el Echo reproduzca audio.
- Este servicio en Cloudflare.
- Rutinas con webhook, la dirección a la que el bot recibe el aviso, en Chief y, si lo configuras, en Linxis. Otros bots entran cuando pones su URL de webhook.
- Puente del robot en `ROBOT_BRIDGE_URL`, si vas a usar música, Groki, los juegos, el aviso, el pedido, la actividad, el cuento escrito, la conversación o la pausa.
- Acuse hablado inmediato en la skill de bots. Voice Monkey puede leer ese acuse si sus tres variables están configuradas. El detalle queda en el chat.

## Frases de lanzamiento (Amazon)

`abre`, `lanza`, `empieza`, `pregunta a`, `dile a`, `pídele a` + Chief.

Para Groki, las mismas frases de Amazon + mi groki. Ejemplo: «Alexa, abre mi groki».

No uses «despierta»: Amazon no la ofrece como frase de lanzamiento. En la skill de Groki, «despierta a Groki» se dice con la skill ya abierta.

## Ejemplos

- «Alexa, dile a Chief qué hay para hoy»: Chief
- «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar»: Linxis
- «Alexa, pregunta a Chief que Lingxis: qué hay listo para revisar»: Linxis
- «Alexa, pide a Chief que ponga la música del robot»: estación de música
- «Alexa, abre mi groki»: skill de Groki
- Con la skill de Groki abierta, «pon la música»: canción con baile
- Con la skill de Groki abierta, «pon un cuento de Nemo»: cuento escrito
- Con la skill de Groki abierta, «dile a Groki que diga ya está la cena»: aviso
- Con la skill de Groki abierta, «pregúntale a Groki qué hora es»: pedido
- Con la skill de Groki abierta, «actividad con Groki»: actividad compartida
- Con la skill de Groki abierta, «conversemos»: conversación de varios turnos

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

«Buenos días» en la skill de bots sigue yendo a Chief.

## Voice Monkey

Voice Monkey es opcional. Hacen falta las tres variables: `VOICE_MONKEY_URL`, `VOICE_MONKEY_TOKEN` y `VOICE_MONKEY_DEVICE`.

Tras un acuse correcto, el servicio pide a Voice Monkey que lea ese mismo acuse y no espera la respuesta, para no pasar el límite de unos 8 segundos de Alexa.

## Skill de Groki

Objetivo: hablar con Groki desde el Echo, sin pasar por un bot.

`POST /alexa-groki` verifica la firma de Alexa y compara el ID de la skill con `ALEXA_GROKI_SKILL_ID`. Si esa variable falta en producción, rechaza todo. Un pedido de la skill de bots no entra en `/alexa-groki`, ni uno de Groki en `/alexa`, cuando los dos IDs están configurados y son distintos.

La skill de Groki no llama al webhook de ningún bot. El nombre hablado puede ser `groki`, `groky`, `groqui`, `grokibot` o «el robot».

Si abres la skill sin pedido, Alexa dice «Groki aquí. ¿Qué necesitas?»

Ayuda: `Pide una canción o un cuento, un control de Groki, hora de dormir, buenos días, modo misión, o un juego: Simón dice, trivia o búsqueda del tesoro.` Esa ayuda no nombra la conversación. Para conversar, usa las frases de [Conversación de Groki](#conversación-de-groki).

Si no se entiende: `No te entendí. Pide una canción, un control de Groki, hora de dormir, buenos días, modo misión, o un juego.`

Canciones: las frases de canción consultan `ROBOT_BRIDGE_URL`, que tiene que apuntar a `GET /alexa/canciones`, con `q` y `bailar=1`. «Pon un cuento» o «pon el cuento», sin las marcas del cuento escrito, consulta la misma URL sin `bailar`. Reanudar tampoco añade `bailar`. Las reglas de HTTPS y mismo sitio web no cambian. Si el audio falla, oyes «No pude obtener el audio del puente.» o «Esa URL de audio no es válida.»

Si ya habías pegado el modelo de Groki, pégalo otra vez desde `skill-package-groki/interactionModels/custom/es-ES.json` y pulsa **Build Model**. Sin ese modelo, Alexa no reconoce el aviso, el pedido, la actividad, las frases nuevas de cuento, la conversación, ni «sí» o «no».

Control, dormir, despertar y misión usan `POST /alexa/accion` en el mismo sitio web que `ROBOT_BRIDGE_URL`, con `saludar`, `bailar`, `sentarse`, `foto`, `cara`, `dormir`, `despertar` o `mision`. Dormir responde en voz suave. Misión dice «Atención. Modo misión espía activado.» y, en voz baja, «Groki entra en silencio.»

«Buenos días» a secas en esta skill despierta a Groki.

Durante una conversación, un control, dormir, despertar o misión no se hace. Oyes «Eso no lo puedo hacer desde Alexa.» El detalle está en [Conversación de Groki](#conversación-de-groki).

Si Groki no está conectado, oyes «Groki no está conectado.» Si el puente no está configurado o falla, oyes «No pude hablar con Groki.»

Si pides una cara que la skill no reconoce, Alexa pregunta «¿Qué cara quieres que ponga Groki?»

## Cuentos escritos de Groki

Objetivo: oír un cuento escrito cuando el pedido nombra a Nemo, Los Thitos, Phoebe, uno cortito o princesas.

Con la skill abierta, di por ejemplo «pon un cuento de Nemo», «cuéntame un cuento de Los Thitos», «léeme un cuento de Phoebe», «un cuento cortito» o «pon un cuento de princesas». También valen «reproduce un cuento…», «cuéntame un cuento…», «un cuento…» y «léeme un cuento…» si nombran a Nemo, Los Thitos, Phoebe, uno cortito o princesas.

La skill pide el texto al puente con `POST /alexa/cuento`. Alexa lee lo que devuelve el puente, deja el micrófono abierto y espera tu respuesta o el silencio. Después sigue el cuento.

Para que también pueda leer un cuento ya contado, añade «otra vez», «de nuevo», «repetir» o «repite» al pedirlo. Por ejemplo: «pon un cuento de Nemo otra vez». Si ya leyeron todos, Alexa pregunta «Ya les leí los cuentos que tenía. ¿Quieren que repita uno?»

«Pon un cuento» sin nombrar a Nemo, Los Thitos, Phoebe, uno cortito o princesas sigue pidiendo el audio.

Si pides ayuda durante el cuento, Alexa repite la pregunta de pausa. Si dices pausa, para o cancela, Alexa corta el cuento con «Dejamos el cuento aquí. Otro día les cuento.» Después ya no se puede reanudar. Mientras el cuento espera tu respuesta, reanudar lo sigue.

Si dices «conversemos» u otra frase de conversación durante el cuento, la skill pide pausar el cuento y después abre la conversación. Ese cuento ya no se puede seguir. Alexa no lee la despedida del cuento: dice «¿Qué hago?» El detalle está en [Conversación de Groki](#conversación-de-groki).

Si no se puede leer el cuento, oyes «No pude leer el cuento.»

Deberías oír la primera parte del cuento y la pregunta.

Pendiente: este repositorio no incluye el texto del cuento. Lo que oyes lo entrega el puente.

## Aviso y pedido a Groki

Objetivo: mandar un aviso o un pedido libre al puente, sin pasar por un bot.

Un aviso es algo que Groki dice tal cual, en voz alta. Un pedido es algo que Groki te contesta en voz alta. Las dos respuestas las oyes en Groki, no en el Echo.

Con la skill abierta:

- Aviso: «dile a Groki que diga…», «que Groki diga…», «avísale a Groki que…» o «manda un aviso a Groki…»
- Pedido: «pregúntale a Groki…» o «pídele a Groki…»

La skill envía el texto a `POST /alexa/pedido`. Si el puente lo acepta, oyes «Listo, se lo paso a Groki.» Si el pedido está bloqueado, oyes «Eso no se puede pedir por Alexa.»

Si el aviso o el pedido llega vacío, oyes «Repite el aviso.» o «Repite el pedido.» y el micrófono sigue abierto. Si el texto pasa de 240 caracteres, oyes «Eso es muy largo para mandarlo a Groki.» Si llegan muchos seguidos, oyes «Groki recibió muchos pedidos seguidos. Prueba en un momento.»

Puedes mandar un aviso o un pedido durante un juego o una actividad. Una vez enviado, Alexa cierra la skill y ese juego o esa actividad ya no sigue en el Echo. Durante un cuento escrito, el aviso o el pedido cuenta como tu respuesta al cuento. Durante una conversación, un pedido entra como turno en `POST /alexa/turno` y oyes la respuesta en el Echo. Un aviso manda «dile a groki que diga» y el puente responde «Eso no lo puedo hacer desde Alexa.» Para un aviso, cierra la conversación y pídelo fuera.

Deberías oír «Listo, se lo paso a Groki.»

## Juegos de Groki

Objetivo: jugar por turnos con Groki, con la sesión abierta.

Los juegos viven solo en `/alexa-groki`. Al empezar, Alexa deja la sesión abierta y guarda el juego, el turno, el puntaje y la pista. Lo dicho en el turno siguiente es la respuesta. Simón dice y trivia usan `POST /alexa/juego`. El tesoro usa `POST /alexa/tesoro` cuando dices «listo».

Inicio:

- «juguemos a Simón dice» o «Simón dice con Groki»
- «juguemos trivia», «concurso de trivia» o «trivia con Groki»
- «búsqueda del tesoro» o «juguemos a buscar el tesoro»

«Para», «terminar», «ya no» o parar cierran el juego con «Juego terminado. Puntaje: …»

Pedir ayuda durante un juego repite las reglas y deja la sesión abierta.

Simón dice: Alexa dicta una de nueve órdenes. A veces la orden no trae «Simón dice». Haz la orden solo si la trae. A veces Groki se equivoca y Alexa dice «Groki se equivocó y puso cara de vergüenza.» Luego pregunta «¿Seguimos?» Para seguir: «sí», «seguimos», «sigue», «otra» o «dale». Cada ronda que sigues suma un punto.

Trivia: cinco preguntas fijas de animales, países, historia general y ciencia. Alexa evalúa la respuesta sin bots. Acepta mayúsculas, tildes y algunas variantes. Al final dice el puntaje de 5.

Tesoro: tres pistas, en este orden: algo azul, un juguete, algo rojo. Cuando dices «listo», el puente mira y responde si lo encontró, si no, o si no pudo ver bien. Alexa no lee en voz alta un detalle extra del puente.

Si el puente falla durante un juego, oyes el aviso y la sesión sigue abierta. Un juego en la skill de bots no empieza: ese pedido va a Chief.

Durante un juego, «soy…», «respondo…» o «abre la actividad» no abren la actividad. Siguen en el juego.

Si dices «conversemos» u otra frase de conversación durante el juego, la skill guarda el juego y después abre la conversación. El detalle está en [Conversación de Groki](#conversación-de-groki).

## Actividades compartidas

Objetivo: abrir una actividad con Groki, sumarte, responder y salir, con la sesión abierta cuando el puente espera.

Una actividad compartida es un juego de preguntas por turnos entre Groki, Alexa, la app del robot y el parlante.

Con la skill abierta:

1. Di «actividad con Groki», «sigamos la actividad» o «abre la actividad».
2. Alexa dice lo que responde el puente. Si espera una respuesta, añade «Di respondo y luego tu respuesta.»
3. Si pide el nombre, añade «Di soy y luego tu nombre.» Di «soy…», «me llamo…», «súmate a la actividad…» o «une a … a la actividad».
4. Para responder, di «respondo…», «la respuesta es…» o «yo digo…».
5. Di «cómo va la actividad» o «a quién le toca en la actividad» para oír el estado.
6. Di «sal de la actividad», «salir de la actividad» o «deja la actividad» para salir.

Si intentas responder sin abrir la actividad, oyes «Primero hay que abrir la actividad.» Si el nombre o la respuesta llega vacío o demasiado largo, oyes «Repite el nombre.» o «Repite la respuesta.» El nombre admite hasta 30 caracteres. La respuesta admite hasta 240.

Mientras espera, pedir ayuda o decir algo que no se entiende repite «Di respondo…» o «Di soy…».

La skill usa `POST /alexa/actividad`. Lo que dice Groki en cada turno lo entrega el puente.

Si dices «conversemos» u otra frase de conversación mientras la actividad espera, la skill guarda esa espera y después abre la conversación. El detalle está en [Conversación de Groki](#conversación-de-groki).

Deberías oír lo que dice el puente. Si espera, deberías oír «Di respondo y luego tu respuesta.» o «Di soy y luego tu nombre.»

Pendiente: este repositorio no incluye el texto de la actividad. Lo que oyes lo entrega el puente.

## Conversación de Groki

Objetivo: hablar con Groki en varios turnos desde el Echo, con la sesión abierta.

Con la skill abierta, di «conversemos», «hablemos», «conversemos con Groki», «hablemos con Groki», «quiero conversar con Groki» o «quiero hablar con Groki». Alexa dice «¿Qué hago?» y deja el micrófono abierto. Al abrir, la skill crea el identificador de la conversación y no llama al puente.

Si había un cuento escrito, un juego o una espera de actividad, la skill primero pausa lo abierto. En un cuento, pide `POST /alexa/cuento` con `accion` `pausar`. El puente cierra esa sesión del cuento, así que después ya no se puede seguir. Alexa no lee «Dejamos el cuento aquí. Otro día les cuento.»: dice «¿Qué hago?» En un juego o una actividad, guarda la pausa con `POST /alexa/pausa` y puedes reanudarla después. Si la pausa sale bien, la sesión queda solo en la conversación y oyes «¿Qué hago?» Si no se puede guardar, oyes «No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar.» y lo abierto sigue. Si falta el aparato, oyes «No pude abrir la conversación.» Si había un cuento, un juego o una actividad, eso sigue abierto.

En cada turno siguiente, la skill manda `{sesion, aparato, texto}` a `POST /alexa/turno` y lee `decir`. Un turno libre manda lo que dijiste. «sí» manda «sí». «no» manda «no». Reanudar manda «sigue». Un pedido manda el texto del pedido. Un control manda una frase fija, por ejemplo «saluda» o «pon cara». Un aviso manda «dile a groki que diga». El puente rechaza esas frases fijas de control y de aviso con «Eso no lo puedo hacer desde Alexa.»

Si `seguir` es verdadero, Alexa lee `decir` y espera. Si hay silencio, pregunta «¿Sí o no?» cuando `confirmar` es verdadero, y «¿Qué hago?» cuando es falso. Si `seguir` es falso, lee `decir` y cierra la sesión. Si dices solo «gracias», «listo», «chau», «adiós» o «salir», el puente responde «Hasta luego.» y cierra. Si el puente espera un sí o un no, esas despedidas no cierran: cualquier respuesta distinta de «sí» cuenta como no. Si pasan unos 90 segundos sin un turno, el puente olvida esa conversación y la siguiente frase empieza otra.

Pausa, para o cancela cierran la conversación. Alexa no dice nada. Pedir ayuda, o una frase que no se entiende, hace que Alexa pregunte otra vez «¿Qué hago?» Si pides una canción, un cuento, un juego o abrir la actividad, sales de la conversación y empieza eso.

Si el texto pasa de 240 caracteres, oyes «Eso es muy largo. Dilo más corto.» Si el puente no responde, oyes «El puente no me respondió. Di sigue para ver si ya está.»

Fuera de la conversación, «sí» y «no» siguen el cuento, el juego o la actividad. Si no hay nada abierto, oyes «No te entendí. Pide una canción, un control de Groki, hora de dormir, buenos días, modo misión, o un juego.» Un pedido fuera de la conversación sigue yendo a `POST /alexa/pedido`.

Deberías oír «¿Qué hago?» al abrir la conversación, y la respuesta de Groki en cada turno.

Pendiente: este repositorio no incluye el puente. La conversación solo funciona si ese servicio atiende `POST /alexa/turno`. Lo que dice Groki lo entrega el puente. Un juego o una actividad pausados al conversar se pueden reanudar después, como cualquier otra pausa guardada.

## Pausa de Groki

Objetivo: pausar un juego o una actividad y seguir después, cortar un cuento escrito, o cerrar una conversación.

Pausa, parar, cancelar y reanudar en `/alexa-groki` miran primero una conversación abierta. En ese caso, pausa, parar o cancelar cierran la conversación y no guardan pausa. Reanudar manda «sigue» a `POST /alexa/turno`. Si no hay conversación, miran un cuento escrito abierto, luego un juego abierto, luego una espera de actividad, y si no hay nada abierto leen `POST /alexa/pausa` con `accion` `leer` y `aparato` igual a `context.System.device.deviceId`. Esa ruta usa la misma autenticación que `POST /alexa/accion`. El cuerpo no añade campos fuera de `accion`, `aparato` y, al guardar, `pausa`.

Durante un cuento escrito, si dices pausa, para o cancela, la skill pide pausar el cuento, Alexa dice «Dejamos el cuento aquí. Otro día les cuento.» y cierra la sesión. Después ya no se puede reanudar. Si dices «conversemos», la skill también pide pausar el cuento y abre la conversación. Alexa dice «¿Qué hago?» Mientras el cuento espera tu respuesta, reanudar lo sigue.

Si hay un juego o una espera de actividad y dices pausa, la skill guarda el estado con `accion` `guardar` y cierra la sesión. Si no puede guardar, dice «No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar.» y deja la sesión abierta.

Si no hay nada abierto y hay una pausa guardada: Pausa dice «En pausa.» y deja la pausa. Parar o Cancelar terminan el juego guardado con el puntaje, o salen de la actividad guardada, cierran la sesión y borran la pausa. Reanudar un juego guardado espera a borrar la pausa y repite la pregunta, la pista o «¿Seguimos?». Reanudar una actividad guardada pide `accion` `estado`. Si la actividad sigue abierta, espera a borrar la pausa y vuelve a la espera. Si el estado no es abierta, borra la pausa y reanuda el audio.

Si paras o cancelas un juego abierto, el juego termina con el puntaje. Si paras o cancelas una actividad abierta, sales de esa actividad. En los dos casos se borra la pausa de ese aparato. Si un turno termina el juego, también borra la pausa.

Pedir una canción, un cuento de audio, un cuento escrito, un juego o una actividad abierta borra la pausa de ese aparato. Si abrir la actividad pide el nombre, la pausa se queda hasta que la actividad quede abierta. Un fallo al borrar no impide reproducir ni seguir. Los avisos de Audio Player no borran la pausa. La pausa de un aparato no se lee en otro. El puente borra la pausa a los 30 minutos.

Cada pedido de Groki tiene un presupuesto de 7,5 segundos. `POST /alexa/pausa` espera como máximo 1,5 segundos. Salir, estado, abrir y unirse usan el menor entre `COS_WEBHOOK_TIMEOUT_MS` y lo que queda del presupuesto. Si la sesión sigue abierta, la skill espera el borrado. Si la sesión cierra por Parar, Cancelar o audio nuevo, el borrado puede seguir después de la respuesta.

Si no hay conversación, cuento, juego, actividad ni pausa guardada, pausa, para y cancela detienen el audio y Alexa no dice nada. Reanudar sigue el audio. Si no hay nada que reanudar, oyes «No hay audio para reanudar.»

Deberías oír «En pausa.» al pausar un juego o una actividad, y la pregunta o la espera al reanudar.

## Estación de música, Plan A

El puente `grok-bot-robot` corre en una máquina virtual sin Bluetooth. El ESP32-S3 del robot solo tiene Bluetooth de bajo consumo, no audio Bluetooth clásico. Plan A usa esta skill para que el Echo Dot reproduzca audio del puente por HTTPS. Alexa usa Audio Player para esa reproducción. No hay Bluetooth en este camino.

Al pedir música o un cuento, el servicio consulta `ROBOT_BRIDGE_URL`. Esa URL tiene que ser HTTPS. Si hay `ROBOT_BRIDGE_TOKEN`, manda `Authorization: Bearer <ROBOT_BRIDGE_TOKEN>`. Si están configurados, manda también `CF-Access-Client-Id` y `CF-Access-Client-Secret`. Añade `q` con lo que dijiste, por ejemplo música o cuento.

Respuesta del puente:

```json
{ "url": "https://<origen-del-puente>/...", "token": "<opcional>" }
```

Solo se acepta `url` HTTPS del mismo sitio web que `ROBOT_BRIDGE_URL`. Cualquier otra URL se rechaza y Alexa dice «Esa URL de audio no es válida.» Si el puente no responde, Alexa dice «No pude obtener el audio del puente.»

Si la URL vale, Alexa recibe la orden de reproducir, reemplaza lo que estuviera sonando, empieza en el milisegundo 0 y guarda esa misma URL como marca de la pista. El `token` opcional del puente no se usa para la reproducción.

En la skill de bots, pedir música no añade `bailar`. El baile de Groki va con las canciones de la skill de Groki.

## Controles de audio

En la skill de bots, pausa, parar y cancelar detienen la reproducción. Alexa no dice nada.

En la skill de Groki, si hay una conversación abierta, pausa, parar o cancelar cierran la conversación, y reanudar manda «sigue». Si hay un cuento escrito, un juego o una espera de actividad abiertos, esas órdenes siguen esa sesión. Si no hay nada abierto y hay una pausa guardada, Pausa dice «En pausa.», y Parar o Cancelar terminan lo guardado. Si no hay pausa, detienen la reproducción y Alexa no dice nada. Si hay un juego abierto, parar cierra el juego con el puntaje.

Reanudar usa la marca y el punto donde iba el audio, si esa marca sigue siendo una URL HTTPS del mismo sitio web que el puente. Si no, vuelve a pedir la URL al puente y retoma en ese mismo punto. Si tampoco puede, Alexa dice «No hay audio para reanudar.»

Los avisos de Alexa de que el audio empezó, terminó, se detuvo, está por terminar o falló reciben una respuesta vacía válida. Esta skill no encadena la pista siguiente.

## Estación de música, Plan B (respaldo, fuera de este código)

Un celular viejo en casa recibe el audio del puente por internet y lo pasa al Echo Dot por Bluetooth. Este repositorio no implementa Plan B.

## Checklist de construcción

1. Crea los webhooks de Chief y, si los vas a usar, de Linxis y de cualquier otro bot.
2. Guarda los secretos del servicio y pon `SKILL_APPLICATION_ID` en `wrangler.toml`.
3. Pega el modelo de interacción de bots, incluido `es-ES`, y activa Audio Player.
4. Publica el servicio en Cloudflare y, en la consola de Alexa, en Endpoint, HTTPS, pega `https://<tu-worker>.<tu-subdominio>.workers.dev/alexa`.
5. En la pestaña Test, escribe «dile a Chief qué hay para hoy».
   Deberías oír: «Listo, Chief ya está en eso.»
6. En el Echo, di «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar».
   Deberías oír: «Listo, Linxis ya está en eso.»
7. Si configuraste el puente, di «Alexa, pide a Chief que ponga la música del robot».
   Deberías oír el audio en el Echo. Pausa y reanuda para comprobar los controles.
8. Si vas a usar Groki, crea la segunda skill, pega `skill-package-groki/`, activa Audio Player y pon `ALEXA_GROKI_SKILL_ID` en `wrangler.toml`. Guarda `ROBOT_BRIDGE_URL` si aún no está.
9. Publica de nuevo y, en la skill de Groki, pega `https://<tu-worker>.<tu-subdominio>.workers.dev/alexa-groki`.
10. En la pestaña Test de Groki, escribe «abre mi groki».
    Deberías oír: «Groki aquí. ¿Qué necesitas?»
11. Con la skill de Groki abierta, di «dile a Groki que salude».
    Deberías oír: «¡Listo, Groki te saluda!»
12. Di «juguemos trivia».
    Deberías oír: «Concurso de trivia.» y la primera pregunta. Di «para» para cerrar. Deberías oír el puntaje.
13. Con la skill de Groki abierta, di «dile a Groki que diga hola».
    Deberías oír: «Listo, se lo paso a Groki.»
14. Con la skill de Groki abierta, di «conversemos».
    Deberías oír: «¿Qué hago?» Di una frase corta. Deberías oír la respuesta de Groki. Di «para» para cerrar.

## Fuera del MVP

- Escucha continua sin la palabra «Alexa». La conversación de Groki usa el micrófono abierto de cada turno.
- Publicar la skill.
- YouTube Music.
- Enviar, comprar o borrar por voz.
- Código de Plan B.
- Que la skill de Groki hable con Chief u otros bots.

## Pendiente

Este repositorio no incluye el puente del robot. La reproducción en el Echo solo funciona si ese servicio responde en `ROBOT_BRIDGE_URL` (`GET /alexa/canciones`) con una URL HTTPS del mismo sitio web.

Los controles, las rutinas, los juegos, el aviso, el pedido, la actividad, el cuento escrito, la conversación y la pausa de Groki solo funcionan si ese mismo puente atiende `POST /alexa/accion`, `POST /alexa/pedido`, `POST /alexa/juego`, `POST /alexa/tesoro`, `POST /alexa/actividad`, `POST /alexa/cuento`, `POST /alexa/turno` y `POST /alexa/pausa`.

El paquete de Groki en este repositorio solo trae el modelo `es-ES`.
