# Skill de Alexa para Chief

Habla con tus bots desde un Amazon Echo. Di «Alexa, dile a Chief qué hay para hoy». Alexa responde «Listo, Chief ya está en eso.» El detalle llega después al chat del bot.

Esta skill es para ti si instalas o usas el servicio en Cloudflare y un Echo. El mismo Worker sirve dos skills. La skill de bots usa la invocación **Chief** y el endpoint `/alexa`. Por defecto el pedido va a Chief. Linxis se alcanza con el prefijo hablado `que Linxis:` o `que Lingxis:`. La skill de Groki usa la invocación **mi groki** y el endpoint `/alexa-groki`. Esa skill habla solo con el puente de Groki: canciones con baile, controles, dormir, despertar y misión. No despierta bots.

Versión en inglés: [README.en.md](./README.en.md).

Guías:

- [Diseño y uso en español](./docs/DISENO-MVP.md)
- [Design and use in English](./docs/DISENO-MVP.en.md)

La [guía original con capturas de la consola de Alexa](https://debbie.codes/blog/talk-to-my-bots-through-alexa/) sigue sirviendo para crear la skill. El nombre de invocación, el idioma y los secretos de esta copia ya no coinciden con ese texto. Sigue los pasos de abajo.

## Por qué Alexa solo acusa recibo

Alexa tiene unos 8 segundos para la respuesta final. El webhook del bot, la dirección a la que el bot recibe el aviso por internet, solo confirma que la rutina despertó. Por eso Alexa dice un acuse corto y la respuesta queda en el chat.

Cualquier persona cerca del Echo puede hablarle. Alexa no comprueba quién habló. Cada pedido sale marcado como solo lectura. El bot tiene que respetar esa marca.

## Inicio rápido

Necesitas Node 22 o superior, una cuenta de Cloudflare, una cuenta de desarrollador de Amazon, y la URL y la clave del webhook de Chief. Si vas a usar Linxis, música del robot o Voice Monkey, ten también esos datos.

1. Crea la skill en la [consola de desarrollador de Alexa](https://developer.amazon.com/alexa/console/ask): Create Skill, Custom, Provision your own.
2. Pega el modelo de `skill-package/interactionModels/custom/es-ES.json`. El nombre de invocación es `chief`.
3. Añade también `en-US.json` y `en-GB.json` si tu Echo está en inglés.
4. En Interfaces, activa Audio Player, la reproducción de audio de Alexa.
5. Guarda y pulsa **Build Model**.
6. Copia el skill ID (`amzn1.ask.skill.…`).
7. Pon ese ID en `wrangler.toml`, en `[vars]`, clave `SKILL_APPLICATION_ID`. No es un secreto. Si falta, `/alexa` rechaza todas las peticiones. Para la skill de Groki, crea otra skill con invocación `mi groki`, pega `skill-package-groki/`, y pon su ID en `ALEXA_GROKI_SKILL_ID`. Si falta en producción, `/alexa-groki` rechaza todas las peticiones.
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
11. En la consola de la skill de bots, Endpoint, HTTPS, pega `https://<tu-worker>.<tu-subdominio>.workers.dev/alexa`. En la skill de Groki, pega `https://<tu-worker>.<tu-subdominio>.workers.dev/alexa-groki`. Elige la opción SSL de subdominio con certificado comodín. Guarda.
12. En la pestaña Test, pon Development. Escribe «dile a Chief qué hay para hoy». Deberías oír «Listo, Chief ya está en eso.»

Antes de probar: el idioma de la skill tiene que coincidir con el del Echo, y el Echo tiene que estar en la misma cuenta de Amazon. Si no, Alexa no encuentra la skill.

Luego, en el Echo: «Alexa, dile a Chief qué hay para hoy.»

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

Di «Alexa, abre mi groki». Esta skill acepta el nombre `groki`, `groky`, `groqui`, `grokibot` o «el robot».

- Jukebox con baile: «pon la canción…», «pon mi última canción», «pon la música», «pon música» o «pon una canción de Groki». El servicio consulta `GET /alexa/canciones` en `ROBOT_BRIDGE_URL` y añade `bailar=1`. Un cuento no añade `bailar`.
- Control: «dile a Groki que salude», «que Groki salude», «dile a Groki que baile», «que se siente», «dile a Groki que saque una foto», «dile a Groki que ponga cara feliz». Esas órdenes van a `POST /alexa/accion` en el origen de `ROBOT_BRIDGE_URL`.
- Dormir: «hora de dormir» o «Groki a dormir». Alexa responde en SSML con voz suave.
- Despertar: «buenos días», «buenos días Groki», «despierta a Groki» o «rutina de despertar».
- Misión: «modo misión» o «misión espía». Alexa responde en SSML.
- Juegos, con la sesión abierta: «juguemos a Simón dice» o «Simón dice con Groki»; «juguemos trivia», «concurso de trivia» o «trivia con Groki»; «búsqueda del tesoro» o «juguemos a buscar el tesoro». El estado vive en la sesión. «Para», «terminar», «ya no» o parar cierran el juego con el puntaje.
- Simón dice manda `POST /alexa/juego` con `juego:"simon"`. A veces la orden no trae «Simón dice» y Groki puede equivocarse.
- Trivia: cinco preguntas de animales, países, historia general y ciencia. Alexa evalúa la respuesta sin bots y manda `resultado` `acierto` o `fallo`.
- Tesoro: tres pistas. Cuando dices «listo», la skill manda `POST /alexa/tesoro` con la pista.

Si Groki no está conectado, oyes «Groki no está conectado.» Si el puente no está configurado o falla, oyes «No pude hablar con Groki.» Esta skill nunca llama al webhook de un bot.

## Audio del robot

Di «Alexa, pide a Chief que ponga la música del robot». Con la skill abierta, también puedes decir «pon un cuento» o «pon la música». El Echo pide la URL de audio al puente del robot, el servicio que le entrega el audio, y la reproduce. Deberías oír ese audio en el Echo.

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

Vista previa en Cloudflare: `cp .dev.vars.example .dev.vars` y `npm run dev:worker`.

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

## Licencia

MIT © 2026 Debbie O'Brien
