# Skills de Alexa para Chief y Groki

Habla con tus bots desde un Amazon Echo. Di «Alexa, dile a Chief qué hay para hoy». Alexa responde «Listo, Chief ya está en eso.» El detalle llega después al chat del bot.

Esta guía es para ti si instalas o usas el servicio en Cloudflare y un Echo. El mismo servicio atiende dos skills privadas. La skill de bots usa la invocación **Chief** y la ruta `/alexa`. Por defecto el pedido va a Chief. Linxis se alcanza con el prefijo hablado `que Linxis:` o `que Lingxis:`. La skill de Groki usa la invocación **mi groki** y la ruta `/alexa-groki`. Esa skill habla solo con el puente de Groki: canciones con baile, cuentos, controles, dormir, despertar, misión, aviso, pedido, actividades compartidas, juegos por turnos y una conversación de varios turnos. Puedes pausar un juego o una actividad y seguir después. No despierta bots.

Versión en inglés: [README.en.md](./README.en.md).

Guías:

- [Diseño y uso en español](./docs/DISENO-MVP.md)
- [Design and use in English](./docs/DISENO-MVP.en.md)

La [guía original con capturas de la consola de Alexa](https://debbie.codes/blog/talk-to-my-bots-through-alexa/) sigue sirviendo para crear la skill. El nombre de invocación, el idioma y los secretos de esta copia ya no coinciden con ese texto. Sigue los pasos de abajo.

## Por qué Alexa solo acusa recibo

Alexa tiene unos 8 segundos para la respuesta final. El webhook del bot, la dirección a la que el bot recibe el aviso por internet, solo confirma que la rutina despertó. Por eso Alexa dice un acuse corto y la respuesta queda en el chat.

Cualquier persona cerca del Echo puede hablarle. Alexa no comprueba quién habló. Cada pedido sale marcado como solo lectura. El bot tiene que respetar esa marca.

## Inicio rápido

Necesitas Node 22 o superior, una cuenta de Cloudflare, una cuenta de desarrollador de Amazon, y la URL y la clave del webhook de Chief. Si vas a usar Linxis, música del robot o Voice Monkey, ten también esos datos. Si vas a usar Groki, ten la URL del puente del robot.

1. Crea la skill en la [consola de desarrollador de Alexa](https://developer.amazon.com/alexa/console/ask): Create Skill, Custom, Provision your own.
2. Pega el modelo de `skill-package/interactionModels/custom/es-ES.json`. El nombre de invocación es `chief`.
3. Añade también `en-US.json` y `en-GB.json` si tu Echo está en inglés.
4. En Interfaces, activa Audio Player, la reproducción de audio de Alexa.
5. Guarda y pulsa **Build Model**.
6. Copia el skill ID (`amzn1.ask.skill.…`).
7. Pon ese ID en `wrangler.toml`, en `[vars]`, clave `SKILL_APPLICATION_ID`. No es un secreto. Si falta, `/alexa` rechaza todas las peticiones.
8. Instala, entra en Cloudflare y guarda los secretos:

   ```bash
   npm ci
   npx wrangler login
   npx wrangler secret put CHIEF_WEBHOOK_URL
   npx wrangler secret put CHIEF_WEBHOOK_KEY
   npx wrangler secret put LINXIS_WEBHOOK_URL
   npx wrangler secret put LINXIS_WEBHOOK_KEY
   ```

   Si ya tenías `COS_WEBHOOK_URL` y `COS_WEBHOOK_KEY`, siguen valiendo para Chief. No hace falta repetirlos si ya pusiste `CHIEF_*`.

9. Si vas a reproducir audio del robot, guarda también `ROBOT_BRIDGE_URL`. El token y las claves de Cloudflare Access son opcionales: `ROBOT_BRIDGE_TOKEN`, `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`.
10. Publica con `npm run deploy`. Wrangler muestra `https://<tu-worker>.<tu-subdominio>.workers.dev`.
11. En la consola de la skill de bots, Endpoint, HTTPS, pega `https://<tu-worker>.<tu-subdominio>.workers.dev/alexa`. Elige la opción SSL de subdominio con certificado comodín. Guarda.
12. En la pestaña Test, pon Development. Escribe «dile a Chief qué hay para hoy». Deberías oír «Listo, Chief ya está en eso.»

Antes de probar: el idioma de la skill tiene que coincidir con el del Echo, y el Echo tiene que estar en la misma cuenta de Amazon. Si no, Alexa no encuentra la skill.

Luego, en el Echo: «Alexa, dile a Chief qué hay para hoy.»

## Inicio rápido de Groki

Haz esto después del inicio rápido de arriba. Si solo vas a usar Groki, corre antes `npm ci` y `npx wrangler login`, y no necesitas la skill de bots. Necesitas `ROBOT_BRIDGE_URL`. El paquete de Groki en este repositorio solo trae el modelo `es-ES`. El idioma de esta skill tiene que coincidir con el del Echo.

1. Crea otra skill: Create Skill, Custom, Provision your own.
2. Pega el modelo de `skill-package-groki/interactionModels/custom/es-ES.json`. El nombre de invocación es `mi groki`.
3. En Interfaces, activa Audio Player.
4. Guarda y pulsa **Build Model**.
5. Copia el skill ID de esta skill.
6. Quita el comentario de `ALEXA_GROKI_SKILL_ID` en `wrangler.toml` y pon ese ID. No es un secreto. Si falta en producción, `/alexa-groki` rechaza todas las peticiones.
7. Si aún no guardaste `ROBOT_BRIDGE_URL`, guárdalo ahora: `npx wrangler secret put ROBOT_BRIDGE_URL`. Sin esa URL, Groki no puede moverse ni reproducir audio.
8. Publica con `npm run deploy`. Wrangler muestra `https://<tu-worker>.<tu-subdominio>.workers.dev`.
9. En la consola de la skill de Groki, Endpoint, HTTPS, pega `https://<tu-worker>.<tu-subdominio>.workers.dev/alexa-groki`. Elige la opción SSL de subdominio con certificado comodín. Guarda.
10. En la pestaña Test, pon Development. Escribe «abre mi groki». Deberías oír «Groki aquí. ¿Qué necesitas?»

Luego, en el Echo: «Alexa, abre mi groki.»

## Cómo pedir algo

Sin prefijo, el pedido va a Chief.

Para Linxis, empieza el pedido con `que Linxis` o `que Lingxis`. Los dos puntos son opcionales:

- «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar»
- «Alexa, pregunta a Chief que Lingxis qué hay listo para revisar»

El prefijo tiene que ir al inicio, con `que` sin tilde. Si dices `qué Linxis: …`, el pedido entero va a Chief.

Para otro bot, usa `que <Bot>:` o `que <Bot>` solo si ese bot está configurado. Ejemplo, si añadiste Nemo: «Alexa, pregunta a Chief que Nemo: lee el cuento».

Si el nombre no coincide con un bot configurado, el pedido entero se queda en Chief.

Si abres la skill sin pedido, Alexa dice «Chief aquí. ¿Qué necesitas?» Si pides ayuda, explica Chief, el prefijo de Linxis y la música del robot.

Aunque el Echo esté en inglés, las frases de esta skill salen en español.

Si el pedido llega bien, oyes «Listo, Chief ya está en eso.» o «Listo, Linxis ya está en eso.»

## Bots extra

Chief y Linxis siempre están en la lista. Un bot extra entra si pones su URL de webhook.

- Pares `NEMO_WEBHOOK_URL` y `NEMO_WEBHOOK_KEY` para un bot llamado Nemo. Para llamarlo, di `que Nemo`, igual que con Linxis. El nombre sale de la variable sin `_WEBHOOK_URL`.
- O `BOT_WEBHOOKS_JSON`, por ejemplo `{"Nemo":{"url":"https://…","key":"…"}}`. En ese JSON puedes añadir `aliases` si Alexa transcribe el nombre de otra forma.

Los secretos no van al repositorio.

## Skill de Groki

Di «Alexa, abre mi groki». Alexa dice «Groki aquí. ¿Qué necesitas?» Esta skill acepta el nombre `groki`, `groky`, `groqui`, `grokibot` o «el robot».

Si pides ayuda, oyes cómo pedir una canción o un cuento, un control, hora de dormir, buenos días, modo misión, o un juego. Esa ayuda no nombra la conversación. Para conversar, usa las frases de [Conversación con Groki](#conversación-con-groki).

Si la frase no se entiende, oyes «No te entendí. Pide una canción, un control de Groki, hora de dormir, buenos días, modo misión, o un juego.»

Si ya habías creado esta skill, pega otra vez el modelo de `skill-package-groki/interactionModels/custom/es-ES.json` y pulsa **Build Model**. Sin ese modelo, Alexa no reconoce el aviso, el pedido, la actividad, las frases nuevas de cuento, la conversación, ni «sí» o «no».

Esta skill no llama al webhook de ningún bot. Si dices un pedido de Chief, Alexa no lo envía a Chief.

### Canciones y cuentos

Con la skill abierta:

1. Di «pon la canción…», «pon mi última canción», «pon la música», «pon música» o «pon una canción de Groki».
2. El Echo pide el audio al puente y lo reproduce. En una canción, el servicio pide también que Groki baile.
3. Di «pon un cuento» o «pon el cuento» si quieres un cuento. El cuento no pide baile. Ese pedido sigue pidiendo el audio al puente.
4. Si pides un cuento de Nemo, de Los Thitos, de Phoebe, uno cortito o uno de princesas, Alexa lee el cuento escrito. Por ejemplo: «pon un cuento de Nemo», «cuéntame un cuento de Los Thitos», «léeme un cuento de Phoebe», «un cuento cortito» o «pon un cuento de princesas».
5. Alexa lee lo que entrega el puente, deja el micrófono abierto y espera tu respuesta o el silencio. Después sigue el cuento.
6. Para que también pueda leer un cuento ya contado, añade «otra vez», «de nuevo», «repetir» o «repite» al pedirlo. Por ejemplo: «pon un cuento de Nemo otra vez». Si ya leyeron todos, Alexa pregunta «Ya les leí los cuentos que tenía. ¿Quieren que repita uno?»
7. Si pides ayuda durante el cuento, Alexa repite la pregunta. Si dices pausa, para o cancela, Alexa corta el cuento con «Dejamos el cuento aquí. Otro día les cuento.» Después ya no se puede reanudar. Mientras el cuento espera tu respuesta, reanudar lo sigue.
8. Si dices «conversemos» u otra frase de conversación durante el cuento, Alexa corta el cuento y empieza la conversación. Ese cuento ya no se puede seguir. El detalle está en [Conversación con Groki](#conversación-con-groki).

Pausa, para, cancela o reanuda el audio con los controles normales de Alexa. Reanudar no pide baile. Si hay una conversación abierta, un cuento escrito, un juego o una actividad en curso, esos controles actúan sobre eso.

Si el puente no responde al audio, oyes «No pude obtener el audio del puente.» Si la URL no es HTTPS o no está en el mismo sitio web que el puente, oyes «Esa URL de audio no es válida.» Si no se puede leer el cuento escrito, oyes «No pude leer el cuento.»

Deberías oír la canción o el cuento en el Echo. En un cuento escrito, deberías oír la primera parte y la pregunta.

Pendiente: este repositorio no incluye el texto del cuento escrito. Lo que oyes lo entrega el puente.

### Controles, dormir, despertar y misión

Con la skill abierta:

1. Di «dile a Groki que salude», «que Groki salude», «dile a Groki que baile», «que se siente», «dile a Groki que saque una foto» o «dile a Groki que ponga cara feliz».
2. Si Groki acepta la orden, oyes un acuse corto, por ejemplo «¡Listo, Groki te saluda!»
3. Si pides una cara que la skill no reconoce, Alexa pregunta «¿Qué cara quieres que ponga Groki?» y no mueve al robot.
4. Di «hora de dormir» o «Groki a dormir». Alexa habla en voz suave: «Hora de dormir. Groki ya se va a descansar.»
5. Di «buenos días», «buenos días Groki», «despierta a Groki» o «rutina de despertar». Oyes «¡Buenos días! Groki ya despertó.»
6. Di «modo misión» o «misión espía». Oyes «Atención. Modo misión espía activado.» y, en voz baja, «Groki entra en silencio.»

Las caras que reconoce, dichas en español: neutral, feliz o contento, triste, enojado, sorprendido, pensando, guiño, cool, riendo, amor o cariñoso, llorando, confundido, vergüenza o avergonzado, sueño o dormido, seguro, rico, beso, relajado, susto o asustado, tonto o gracioso.

Durante una conversación, un control, dormir, despertar o misión no se hace. Oyes «Eso no lo puedo hacer desde Alexa.» El detalle está en [Conversación con Groki](#conversación-con-groki).

«Buenos días» a secas, en esta skill, despierta a Groki. En la skill de bots, «buenos días» sigue yendo a Chief.

Si Groki no está conectado, oyes «Groki no está conectado.» Si el puente no está configurado o falla, oyes «No pude hablar con Groki.»

### Aviso y pedido

Un aviso es algo que Groki dice tal cual, en voz alta. Un pedido es algo que Groki te contesta en voz alta. Las dos respuestas las oyes en Groki, no en el Echo. Con la skill abierta:

1. Di «dile a Groki que diga…», «que Groki diga…», «avísale a Groki que…» o «manda un aviso a Groki…».
2. Di «pregúntale a Groki…» o «pídele a Groki…» para un pedido.
3. Si Groki lo acepta, oyes «Listo, se lo paso a Groki.»
4. Si el pedido está bloqueado, oyes «Eso no se puede pedir por Alexa.»

Si el aviso o el pedido llega vacío, oyes «Repite el aviso.» o «Repite el pedido.» Si el texto es muy largo, oyes «Eso es muy largo para mandarlo a Groki.» Si llegan muchos seguidos, oyes «Groki recibió muchos pedidos seguidos. Prueba en un momento.»

Puedes mandar un aviso o un pedido durante un juego o una actividad. Una vez enviado, Alexa cierra la skill y ese juego o esa actividad ya no sigue en el Echo. Durante un cuento escrito, el aviso o el pedido cuenta como tu respuesta al cuento. Durante una conversación, un pedido entra como turno y oyes la respuesta en el Echo. Un aviso no se dice: oyes «Eso no lo puedo hacer desde Alexa.» Para un aviso, cierra la conversación y pídelo fuera.

Deberías oír «Listo, se lo paso a Groki.» después de un aviso o un pedido aceptado.

### Juegos por turnos

Los juegos solo existen en la skill de Groki. Alexa deja la sesión abierta. Lo que digas después cuenta como respuesta del turno.

Para empezar, con la skill abierta:

- «juguemos a Simón dice» o «Simón dice con Groki»
- «juguemos trivia», «concurso de trivia» o «trivia con Groki»
- «búsqueda del tesoro» o «juguemos a buscar el tesoro»

«Para», «terminar», «ya no» o el control de parar de Alexa cierran el juego. Oyes «Juego terminado. Puntaje: …»

Si pides ayuda durante un juego, Alexa repite las reglas y el juego sigue.

Si Groki no está conectado o el puente falla durante un juego, oyes el aviso y la sesión sigue abierta.

Durante un juego, «soy…», «respondo…» o «abre la actividad» no abren la actividad. Siguen en el juego.

Si dices «conversemos» u otra frase de conversación durante el juego, Alexa guarda el juego y empieza la conversación. El detalle está en [Conversación con Groki](#conversación-con-groki).

Para pausar el juego, di pausa. Si se guarda, oyes «En pausa.» Luego puedes abrir la skill otra vez y decir reanudar. Alexa repite la pregunta, la pista o «¿Seguimos?»

#### Simón dice

1. Di «juguemos a Simón dice».
2. Oyes «Jugamos a Simón dice.» y una orden, por ejemplo «Simón dice: salta.» Groki intenta hacer esa orden.
3. A veces la orden no trae «Simón dice». A veces Groki se equivoca. Entonces oyes «Groki se equivocó y puso cara de vergüenza.»
4. Alexa pregunta «¿Seguimos?»
5. Haz la orden solo si trae «Simón dice». Luego di «sí», «seguimos», «sigue», «otra» o «dale» para otra ronda. Cada ronda que sigues suma un punto.
6. Di «para» cuando quieras terminar. Oyes el puntaje.

Las órdenes son: salta, siéntate, saluda, baila, estírate, gira, pon cara de susto, pon cara feliz y pon cara de sueño.

#### Trivia

1. Di «juguemos trivia».
2. Oyes «Concurso de trivia.» y la primera pregunta.
3. Responde en voz alta. Alexa dice «¡Bien!» o «Casi. Esa no era.» y pasa a la siguiente.
4. Son cinco preguntas: animales, países, historia general y ciencia. Al terminar oyes «Fin de la trivia. Puntaje: … de 5.»

Las preguntas, en este orden:

1. ¿Qué animal dice miau?
2. ¿Cuál es la capital de Perú?
3. ¿Quién fue el primer hombre en la Luna?
4. ¿Qué planeta está más cerca del Sol?
5. ¿Cuántas patas tiene una araña?

La skill acepta mayúsculas, tildes y algunas variantes, por ejemplo «el gato» o «armstrong». No usa un bot para corregir.

#### Búsqueda del tesoro

1. Di «búsqueda del tesoro».
2. Oyes la primera pista: «muéstrale a Groki algo azul».
3. Trae lo que pide la pista y di «listo».
4. Si Groki lo reconoce, oyes «¡Lo encontraste!» y la siguiente pista.
5. Si no, oyes «Casi. Prueba otra vez.» y la misma pista.
6. Si Groki no pudo ver bien, oyes «Groki no pudo ver bien.» y la misma pista.
7. Son tres pistas: algo azul, un juguete y algo rojo. Al terminar oyes «Fin del tesoro. Puntaje: … de 3.»

Si dices otra cosa en vez de «listo», Alexa repite «Cuando lo tengas, di listo.» y la pista.

### Actividades compartidas

Una actividad compartida es un juego de preguntas por turnos entre Groki, Alexa, la app del robot y el parlante. Con la skill abierta:

1. Di «actividad con Groki», «sigamos la actividad» o «abre la actividad».
2. Alexa dice lo que responde el puente. Si espera una respuesta, añade «Di respondo y luego tu respuesta.»
3. Si pide el nombre, añade «Di soy y luego tu nombre.» Di «soy…», «me llamo…», «súmate a la actividad…» o «une a … a la actividad».
4. Para responder, di «respondo…», «la respuesta es…» o «yo digo…».
5. Di «cómo va la actividad» o «a quién le toca en la actividad» para oír el estado.
6. Di «sal de la actividad», «salir de la actividad» o «deja la actividad» para salir.

Si intentas responder sin abrir la actividad, oyes «Primero hay que abrir la actividad.» Si el nombre o la respuesta llega vacío o demasiado largo, oyes «Repite el nombre.» o «Repite la respuesta.»

Mientras espera, pedir ayuda o decir algo que no se entiende repite «Di respondo…» o «Di soy…».

Si dices para o cancela mientras la actividad espera, Alexa dice solo lo que responde el puente y cierra la skill. No añade «Di respondo y luego tu respuesta.» ni «Di soy y luego tu nombre.» Si Groki no está conectado, oyes «Groki no está conectado.» Si el puente falla, oyes «No pude hablar con Groki.» En esos dos casos Alexa también cierra la skill.

Si dices «conversemos» u otra frase de conversación mientras la actividad espera, Alexa guarda esa espera y empieza la conversación. El detalle está en [Conversación con Groki](#conversación-con-groki).

Para pausar la actividad, di pausa. Si se guarda, oyes «En pausa.» Reanudar vuelve a la espera si la actividad sigue abierta.

Deberías oír lo que dice el puente. Si espera, deberías oír «Di respondo y luego tu respuesta.» o «Di soy y luego tu nombre.» Si dices para o cancela, deberías oír solo lo que dice el puente.

Pendiente: este repositorio no incluye el texto de la actividad. Lo que oyes lo entrega el puente.

### Conversación con Groki

Objetivo: hablar con Groki en varios turnos desde el Echo.

Con la skill abierta:

1. Di «conversemos», «hablemos», «conversemos con Groki», «hablemos con Groki», «quiero conversar con Groki» o «quiero hablar con Groki».
2. Alexa dice «¿Qué hago?» y deja el micrófono abierto.
3. Di tu frase. Alexa lee lo que responde Groki. Si la conversación sigue, espera el siguiente turno.
4. Si Groki pide una confirmación, di «sí» o «no». Si no dices nada, Alexa pregunta «¿Sí o no?»
5. Si no dices nada en un turno normal, Alexa pregunta otra vez «¿Qué hago?»
6. Para cerrar, di pausa, para o cancela. Alexa cierra la skill. También puedes decir solo «gracias», «listo», «chau», «adiós» o «salir». Oyes «Hasta luego.» y Alexa cierra. Si Groki espera un sí o un no, esas despedidas no cierran: di «sí» o «no». Si pasan unos 90 segundos sin hablar, la conversación se olvida y la siguiente frase empieza otra.

Si había un cuento escrito, un juego o una actividad abiertos, Alexa primero pausa lo abierto y después empieza la conversación. En un juego o una actividad, esa pausa se guarda y puedes reanudarla después. Un cuento queda cortado, como al decir pausa. Si la pausa sale bien, oyes «¿Qué hago?»

Si no se puede guardar la pausa, oyes «No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar.» El cuento, el juego o la actividad siguen abiertos.

Si Alexa no sabe de qué Echo viene el pedido, oyes «No pude abrir la conversación.» Si había un cuento, un juego o una actividad, eso sigue abierto.

Durante la conversación:

- Un «sí» o un «no» cuentan como tu respuesta a Groki.
- Reanudar manda «sigue» a Groki.
- Pedir ayuda, o decir algo que no se entiende, hace que Alexa pregunte otra vez «¿Qué hago?»
- Un control, dormir, despertar o misión no se hace dentro de la conversación. Oyes «Eso no lo puedo hacer desde Alexa.»
- Un pedido entra como turno y oyes la respuesta en el Echo. Un aviso no se dice: oyes «Eso no lo puedo hacer desde Alexa.» Para un aviso, cierra la conversación y pídelo fuera.
- Si pides una canción, un cuento, un juego o abrir la actividad, sales de la conversación y empieza eso.

Si tu frase pasa de 240 caracteres, oyes «Eso es muy largo. Dilo más corto.» y el micrófono sigue abierto. Si el puente no responde, oyes «El puente no me respondió. Di sigue para ver si ya está.»

Fuera de la conversación, «sí» y «no» siguen el cuento, el juego o la actividad. Si no hay nada abierto, oyes «No te entendí. Pide una canción, un control de Groki, hora de dormir, buenos días, modo misión, o un juego.»

Deberías oír «¿Qué hago?» al abrir la conversación, y la respuesta de Groki en cada turno.

Pendiente: este repositorio no incluye el puente. La conversación solo funciona si ese servicio atiende los turnos. Lo que dice Groki lo entrega el puente. Un juego o una actividad pausados al conversar se pueden reanudar después, como cualquier otra pausa guardada.

### Pausa y reanudación

1. Durante un juego o una actividad, di pausa. Si se guarda, oyes «En pausa.»
2. Si no se puede guardar, oyes «No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar.»
3. Abre la skill otra vez y di reanudar. En un juego, Alexa repite la pregunta, la pista o «¿Seguimos?» En una actividad, vuelve a la espera si sigue abierta.
4. Si en vez de seguir quieres terminarlo, abre la skill y di para o cancela. En un juego oyes el puntaje. En una actividad oyes solo lo que responde el puente. Alexa no añade «Di respondo y luego tu respuesta.» ni «Di soy y luego tu nombre.»

Durante un cuento escrito, si dices pausa, para o cancela, Alexa corta el cuento. Después ya no se puede reanudar. Si dices «conversemos», Alexa también corta el cuento y empieza la conversación. Mientras el cuento espera tu respuesta, reanudar lo sigue.

Durante una conversación, pausa, para y cancela cierran la conversación. No guardan la conversación. Reanudar, con la conversación abierta, manda «sigue» a Groki.

Si no hay conversación, cuento, juego, actividad ni pausa guardada, pausa, para y cancela detienen el audio.

Deberías oír «En pausa.» al pausar un juego o una actividad, y la pregunta o la espera al reanudar.

Pendiente: este repositorio no incluye el puente del robot. Canciones, controles, juegos, avisos, pedidos, actividades, cuentos escritos, conversación y pausa solo funcionan si ese servicio responde en `ROBOT_BRIDGE_URL`.

## Audio del robot

Di «Alexa, pide a Chief que ponga la música del robot». Con la skill de bots abierta, también puedes decir «pon un cuento» o «pon la música». El Echo pide la URL de audio al puente del robot, el servicio que le entrega el audio, y la reproduce. Deberías oír ese audio en el Echo. En la skill de bots, pedir música no pide baile a Groki.

Pausa, para, cancela o reanuda con los controles normales de Alexa.

Si el puente no responde, oyes «No pude obtener el audio del puente.» Si la URL no es HTTPS o no está en el mismo sitio web que el puente, el mismo dominio, oyes «Esa URL de audio no es válida.» Si no hay nada que reanudar, oyes «No hay audio para reanudar.»

Pendiente: este repositorio no incluye el puente del robot. La reproducción solo funciona si ese servicio devuelve una URL HTTPS del mismo sitio web que el puente.

## Voice Monkey

Voice Monkey es opcional. Si configuras `VOICE_MONKEY_URL`, `VOICE_MONKEY_TOKEN` y `VOICE_MONKEY_DEVICE`, después de un acuse correcto puede leer ese mismo acuse. Alexa no espera esa llamada.

Si el pedido menciona salud, medicina, dinero, banco, familia o recursos humanos, Alexa igual dice el acuse y Voice Monkey no recibe el aviso.

## Solo lectura

Cada webhook recibe el pedido con `mode: "read-only"`. El servicio solo etiqueta el pedido. La rutina del bot tiene que consultar y responder en el chat, y pedir confirmación en el chat antes de enviar, borrar, comprar, aceptar o cambiar algo.

## Desarrollo local

```bash
cp .env.example .env
npm ci
npm test
npm run dev
npm run curl:fixtures
```

`MOCK_COS=1` evita el envío real al bot. `DEV_SKIP_VERIFY=1` deja pasar peticiones de ejemplo sin firma, solo en local. No lo actives en producción: el servicio no arranca.

Vista previa en Cloudflare: `cp .dev.vars.example .dev.vars` y `npm run dev:worker`. Si pruebas Groki en esa vista previa, pon también `ALEXA_GROKI_SKILL_ID` y `ROBOT_BRIDGE_URL` en `.dev.vars`.

## Seguridad

- Cada petición comprueba la firma de Amazon y la hora. Si falla, se rechaza.
- El skill ID de `/alexa` tiene que coincidir con `SKILL_APPLICATION_ID`. El de `/alexa-groki` tiene que coincidir con `ALEXA_GROKI_SKILL_ID`.
- Las URL y claves viven en secretos de Wrangler, nunca en git.
- El audio solo se acepta si es HTTPS y está en el mismo sitio web que `ROBOT_BRIDGE_URL`.

## Qué no hace

- No lee en voz alta la respuesta final del bot.
- No sustituye la palabra «Alexa».
- No publica la skill en la tienda. Está pensada como skill privada en Development.
- No implementa el respaldo por Bluetooth de un celular.
- La skill de Groki no despierta bots ni envía pedidos a Chief o Linxis.
- No incluye el puente del robot.
- No escucha de forma continua sin la palabra «Alexa». La conversación de Groki usa el micrófono abierto de cada turno.

## Licencia

MIT © 2026 Debbie O'Brien
