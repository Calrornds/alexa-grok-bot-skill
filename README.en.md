# Alexa skills for Chief and Groki

Talk to your bots from an Amazon Echo. Say "Alexa, dile a Chief qué hay para hoy". Alexa answers "Listo, Chief ya está en eso." The detail arrives later in the bot chat.

This guide is for you if you install or use the Cloudflare service and an Echo. The same service serves two private skills. The bots skill uses the invocation name **Chief** and the `/alexa` path. By default the request goes to Chief. You reach Linxis with the spoken prefix `que Linxis:` or `que Lingxis:`. The Groki skill uses the invocation name **mi groki** and the `/alexa-groki` path. That skill talks only to the Groki bridge: songs with dance, stories, controls, sleep, wake, mission, notices, requests, shared activities, turn-based games, and a conversation of several turns. You can pause a game or an activity and continue later. It does not wake bots.

Spanish version: [README.md](./README.md). Spoken examples stay in Spanish because that is what you say to Alexa. In the bots skill, the Echo still speaks Spanish even when the skill locale is English. The Groki package in this repository only includes `es-ES`.

Guides:

- [Diseño y uso en español](./docs/DISENO-MVP.md)
- [Design and use in English](./docs/DISENO-MVP.en.md)

The [original walkthrough with Alexa console screenshots](https://debbie.codes/blog/talk-to-my-bots-through-alexa/) still helps you create the skill. The invocation name, language, and secrets in this copy no longer match that text. Follow the steps below.

## Why Alexa only acknowledges

Alexa has about 8 seconds for the final response. The bot webhook, the address where the bot receives the notice over the internet, only confirms that the routine woke. So Alexa speaks a short acknowledgement and the answer stays in chat.

Anyone near the Echo can talk to it. Alexa does not check who spoke. Every request is marked read-only. The bot has to honour that mark.

## Quick start

You need Node 22 or newer, a Cloudflare account, an Amazon developer account, and Chief's webhook URL and key. If you will use Linxis, robot music, or Voice Monkey, have those details too. If you will use Groki, have the robot bridge URL.

1. Create the skill in the [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask): Create Skill, Custom, Provision your own.
2. Paste the model from `skill-package/interactionModels/custom/es-ES.json`. The invocation name is `chief`.
3. Also add `en-US.json` and `en-GB.json` if your Echo is in English.
4. Under Interfaces, turn on Audio Player, Alexa's audio playback.
5. Save and click **Build Model**.
6. Copy the skill ID (`amzn1.ask.skill.…`).
7. Put that ID in `wrangler.toml`, under `[vars]`, key `SKILL_APPLICATION_ID`. It is not a secret. If it is missing, `/alexa` rejects every request.
8. Install, sign in to Cloudflare, and store the secrets:

   ```bash
   npm ci
   npx wrangler login
   npx wrangler secret put CHIEF_WEBHOOK_URL
   npx wrangler secret put CHIEF_WEBHOOK_KEY
   npx wrangler secret put LINXIS_WEBHOOK_URL
   npx wrangler secret put LINXIS_WEBHOOK_KEY
   ```

   If you already had `COS_WEBHOOK_URL` and `COS_WEBHOOK_KEY`, they still work for Chief. You do not need to set them again if you already set `CHIEF_*`.

9. If you will play robot audio, also store `ROBOT_BRIDGE_URL`. The token and Cloudflare Access keys are optional: `ROBOT_BRIDGE_TOKEN`, `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`.
10. Deploy with `npm run deploy`. Wrangler prints `https://<your-worker>.<your-subdomain>.workers.dev`.
11. In the bots skill console, Endpoint, HTTPS, paste `https://<your-worker>.<your-subdomain>.workers.dev/alexa`. Choose the SSL option for a subdomain with a wildcard certificate. Save.
12. On the Test tab, set Development. Type "dile a Chief qué hay para hoy". You should hear "Listo, Chief ya está en eso."

Before you try it: the skill language must match the Echo language, and the Echo must be on the same Amazon account. Otherwise Alexa will not find the skill.

Then, on the Echo: "Alexa, dile a Chief qué hay para hoy."

## Groki quick start

Do this after the quick start above. If you will only use Groki, first run `npm ci` and `npx wrangler login`, and you do not need the bots skill. You need `ROBOT_BRIDGE_URL`. The Groki package in this repository only includes the `es-ES` model. This skill's language must match the Echo language.

1. Create another skill: Create Skill, Custom, Provision your own.
2. Paste the model from `skill-package-groki/interactionModels/custom/es-ES.json`. The invocation name is `mi groki`.
3. Under Interfaces, turn on Audio Player.
4. Save and click **Build Model**.
5. Copy this skill's skill ID.
6. Uncomment `ALEXA_GROKI_SKILL_ID` in `wrangler.toml` and put that ID there. It is not a secret. If it is missing in production, `/alexa-groki` rejects every request.
7. If you have not stored `ROBOT_BRIDGE_URL` yet, store it now: `npx wrangler secret put ROBOT_BRIDGE_URL`. Without that URL, Groki cannot move or play audio.
8. Deploy with `npm run deploy`. Wrangler prints `https://<your-worker>.<your-subdomain>.workers.dev`.
9. In the Groki skill console, Endpoint, HTTPS, paste `https://<your-worker>.<your-subdomain>.workers.dev/alexa-groki`. Choose the SSL option for a subdomain with a wildcard certificate. Save.
10. On the Test tab, set Development. Type "abre mi groki". You should hear "Groki aquí. ¿Qué necesitas?"

Then, on the Echo: "Alexa, abre mi groki."

## How to ask for something

With no prefix, the request goes to Chief.

For Linxis, start the request with `que Linxis` or `que Lingxis`. The colon is optional:

- "Alexa, pregunta a Chief que Linxis: qué hay listo para revisar"
- "Alexa, pregunta a Chief que Lingxis qué hay listo para revisar"

The prefix must come first, with unaccented `que`. If you say `qué Linxis: …`, the whole request goes to Chief.

For another bot, use `que <Bot>:` or `que <Bot>` only when that bot is configured. Example, if you added Nemo: "Alexa, pregunta a Chief que Nemo: lee el cuento".

If the name does not match a configured bot, the whole request stays with Chief.

If you open the skill with no request, Alexa says "Chief aquí. ¿Qué necesitas?" If you ask for help, it explains Chief, the Linxis prefix, and robot music.

Even if the Echo is in English, this skill speaks Spanish.

If the request arrives, you hear "Listo, Chief ya está en eso." or "Listo, Linxis ya está en eso."

## Extra bots

Chief and Linxis are always on the list. An extra bot joins when you set its webhook URL.

- Pairs `NEMO_WEBHOOK_URL` and `NEMO_WEBHOOK_KEY` for a bot named Nemo. To call it, say `que Nemo`, just as with Linxis. The name comes from the variable without `_WEBHOOK_URL`.
- Or `BOT_WEBHOOKS_JSON`, for example `{"Nemo":{"url":"https://…","key":"…"}}`. In that JSON you can add `aliases` if Alexa transcribes the name another way.

Secrets do not go in the repository.

## Groki skill

Say "Alexa, abre mi groki". Alexa says "Groki aquí. ¿Qué necesitas?" This skill accepts the name `groki`, `groky`, `groqui`, `grokibot`, or "el robot".

If you ask for help, you hear how to ask for a song or a story, a control, bedtime, good morning, mission mode, or a game. That help does not name conversation. To converse, use the phrases in [Conversation with Groki](#conversation-with-groki).

If the phrase is not understood, you hear "No te entendí. Pide una canción, un control de Groki, hora de dormir, buenos días, modo misión, o un juego."

If you already built this skill, paste the model from `skill-package-groki/interactionModels/custom/es-ES.json` again and click **Build Model**. Without that model, Alexa does not recognise a notice, a request, an activity, the new story phrases, conversation, or "sí" or "no".

This skill does not call any bot webhook. If you say a Chief request, Alexa does not send it to Chief.

### Songs and stories

With the skill open:

1. Say "pon la canción…", "pon mi última canción", "pon la música", "pon música", or "pon una canción de Groki".
2. The Echo asks the bridge for the audio and plays it. For a song, the service also asks Groki to dance.
3. Say "pon un cuento" or "pon el cuento" if you want a story. A story does not ask for dance. That request still asks the bridge for the audio.
4. If you ask for a story about Nemo, Los Thitos, Phoebe, a short one, or princesses, Alexa reads the written story. For example: "pon un cuento de Nemo", "cuéntame un cuento de Los Thitos", "léeme un cuento de Phoebe", "un cuento cortito", or "pon un cuento de princesas".
5. Alexa reads what the bridge returns, keeps the microphone open, and waits for your answer or for silence. Then the story continues.
6. So that it can also read a story that was already told, add "otra vez", "de nuevo", "repetir", or "repite" when you ask. For example: "pon un cuento de Nemo otra vez". If they have already heard all of them, Alexa asks "Ya les leí los cuentos que tenía. ¿Quieren que repita uno?"
7. If you ask for help during the story, Alexa repeats the question. If you say pause, stop, or cancel, Alexa cuts the story with "Dejamos el cuento aquí. Otro día les cuento." After that it cannot be resumed. While the story is waiting for your answer, resume continues it.
8. If you say "conversemos" or another conversation phrase during the story, Alexa cuts the story and starts the conversation. That story can no longer be continued. The detail is in [Conversation with Groki](#conversation-with-groki).

Pause, stop, cancel, or resume the audio with the usual Alexa controls. Resume does not ask for dance. If a conversation, a written story, a game, or an activity is in progress, those controls act on that.

If the bridge does not answer the audio, you hear "No pude obtener el audio del puente." If the URL is not HTTPS or is not on the same website as the bridge, you hear "Esa URL de audio no es válida." If the written story cannot be read, you hear "No pude leer el cuento."

You should hear the song or the story on the Echo. In a written story, you should hear the first part and the question.

Pending: this repository does not include the written story text. What you hear comes from the bridge.

### Controls, sleep, wake, and mission

With the skill open:

1. Say "dile a Groki que salude", "que Groki salude", "dile a Groki que baile", "que se siente", "dile a Groki que saque una foto", or "dile a Groki que ponga cara feliz".
2. If Groki accepts the order, you hear a short acknowledgement, for example "¡Listo, Groki te saluda!"
3. If you ask for a face the skill does not recognise, Alexa asks "¿Qué cara quieres que ponga Groki?" and does not move the robot.
4. Say "hora de dormir" or "Groki a dormir". Alexa speaks softly: "Hora de dormir. Groki ya se va a descansar."
5. Say "buenos días", "buenos días Groki", "despierta a Groki", or "rutina de despertar". You hear "¡Buenos días! Groki ya despertó."
6. Say "modo misión" or "misión espía". You hear "Atención. Modo misión espía activado." and, in a low voice, "Groki entra en silencio."

Faces it recognises, spoken in Spanish: neutral, feliz or contento, triste, enojado, sorprendido, pensando, guiño, cool, riendo, amor or cariñoso, llorando, confundido, vergüenza or avergonzado, sueño or dormido, seguro, rico, beso, relajado, susto or asustado, tonto or gracioso.

During a conversation, a control, sleep, wake, or mission is not carried out. You hear "Eso no lo puedo hacer desde Alexa." The detail is in [Conversation with Groki](#conversation-with-groki).

Bare "buenos días", in this skill, wakes Groki. In the bots skill, "buenos días" still goes to Chief.

If Groki is not connected, you hear "Groki no está conectado." If the bridge is not configured or fails, you hear "No pude hablar con Groki."

### Notice and request

A notice is something Groki says out loud, exactly as you said it. A request is something Groki answers out loud. You hear both answers on Groki, not on the Echo. With the skill open:

1. Say "dile a Groki que diga…", "que Groki diga…", "avísale a Groki que…", or "manda un aviso a Groki…".
2. Say "pregúntale a Groki…" or "pídele a Groki…" for a request.
3. If Groki accepts it, you hear "Listo, se lo paso a Groki."
4. If the request is blocked, you hear "Eso no se puede pedir por Alexa."

If the notice or the request arrives empty, you hear "Repite el aviso." or "Repite el pedido." If the text is too long, you hear "Eso es muy largo para mandarlo a Groki." If many arrive in a row, you hear "Groki recibió muchos pedidos seguidos. Prueba en un momento."

You can send a notice or a request during a game or an activity. Once it is sent, Alexa closes the skill and that game or that activity no longer continues on the Echo. During a written story, the notice or the request counts as your answer to the story. During a conversation, a request counts as a turn and you hear the answer on the Echo. A notice is not spoken: you hear "Eso no lo puedo hacer desde Alexa." For a notice, close the conversation and ask for it outside.

You should hear "Listo, se lo paso a Groki." after an accepted notice or request.

### Turn-based games

Games exist only in the Groki skill. Alexa keeps the session open. What you say next counts as the turn answer.

To start, with the skill open:

- "juguemos a Simón dice" or "Simón dice con Groki"
- "juguemos trivia", "concurso de trivia", or "trivia con Groki"
- "búsqueda del tesoro" or "juguemos a buscar el tesoro"

"Para", "terminar", "ya no", or Alexa's stop control close the game. You hear "Juego terminado. Puntaje: …"

If you ask for help during a game, Alexa repeats the rules and the game continues.

If Groki is not connected or the bridge fails during a game, you hear the notice and the session stays open.

During a game, "soy…", "respondo…", or "abre la actividad" do not open the activity. They stay in the game.

If you say "conversemos" or another conversation phrase during the game, Alexa saves the game and starts the conversation. The detail is in [Conversation with Groki](#conversation-with-groki).

To pause the game, say pause. If it is saved, you hear "En pausa." Then you can open the skill again and say resume. Alexa repeats the question, the clue, or "¿Seguimos?"

#### Simon says

1. Say "juguemos a Simón dice".
2. You hear "Jugamos a Simón dice." and an order, for example "Simón dice: salta." Groki tries to do that order.
3. Sometimes the order does not include "Simón dice". Sometimes Groki gets it wrong. Then you hear "Groki se equivocó y puso cara de vergüenza."
4. Alexa asks "¿Seguimos?"
5. Do the order only if it includes "Simón dice". Then say "sí", "seguimos", "sigue", "otra", or "dale" for another round. Each round you continue adds one point.
6. Say "para" when you want to stop. You hear the score.

The orders are: salta, siéntate, saluda, baila, estírate, gira, pon cara de susto, pon cara feliz, and pon cara de sueño.

#### Trivia

1. Say "juguemos trivia".
2. You hear "Concurso de trivia." and the first question.
3. Answer out loud. Alexa says "¡Bien!" or "Casi. Esa no era." and moves to the next question.
4. There are five questions: animals, countries, general history, and science. At the end you hear "Fin de la trivia. Puntaje: … de 5."

The questions, in this order:

1. ¿Qué animal dice miau?
2. ¿Cuál es la capital de Perú?
3. ¿Quién fue el primer hombre en la Luna?
4. ¿Qué planeta está más cerca del Sol?
5. ¿Cuántas patas tiene una araña?

The skill accepts capitals, accents, and some variants, for example "el gato" or "armstrong". It does not use a bot to mark answers.

#### Treasure hunt

1. Say "búsqueda del tesoro".
2. You hear the first clue: "muéstrale a Groki algo azul".
3. Bring what the clue asks for and say "listo".
4. If Groki recognises it, you hear "¡Lo encontraste!" and the next clue.
5. If not, you hear "Casi. Prueba otra vez." and the same clue.
6. If Groki could not see well, you hear "Groki no pudo ver bien." and the same clue.
7. There are three clues: something blue, a toy, and something red. At the end you hear "Fin del tesoro. Puntaje: … de 3."

If you say something other than "listo", Alexa repeats "Cuando lo tengas, di listo." and the clue.

### Shared activities

A shared activity is a turn-based question game among Groki, Alexa, the robot app, and the speaker. With the skill open:

1. Say "actividad con Groki", "sigamos la actividad", or "abre la actividad".
2. Alexa speaks what the bridge answers. If it waits for an answer, it adds "Di respondo y luego tu respuesta."
3. If it asks for the name, it adds "Di soy y luego tu nombre." Say "soy…", "me llamo…", "súmate a la actividad…", or "une a … a la actividad".
4. To answer, say "respondo…", "la respuesta es…", or "yo digo…".
5. Say "cómo va la actividad" or "a quién le toca en la actividad" to hear the status.
6. Say "sal de la actividad", "salir de la actividad", or "deja la actividad" to leave.

If you try to answer without opening the activity, you hear "Primero hay que abrir la actividad." If the name or the answer arrives empty or too long, you hear "Repite el nombre." or "Repite la respuesta."

While it waits, asking for help or saying something that is not understood repeats "Di respondo…" or "Di soy…".

If you say "para" or "cancela" while the activity is waiting, Alexa speaks only what the bridge answers and closes the skill. It does not add "Di respondo y luego tu respuesta." or "Di soy y luego tu nombre." If Groki is not connected, you hear "Groki no está conectado." If the bridge fails, you hear "No pude hablar con Groki." In those two cases Alexa also closes the skill.

If you say "conversemos" or another conversation phrase while the activity is waiting, Alexa saves that wait and starts the conversation. The detail is in [Conversation with Groki](#conversation-with-groki).

To pause the activity, say pause. If it is saved, you hear "En pausa." Resume returns to the wait if the activity is still open.

You should hear what the bridge says. If it waits, you should hear "Di respondo y luego tu respuesta." or "Di soy y luego tu nombre." If you say "para" or "cancela", you should hear only what the bridge says.

Pending: this repository does not include the activity text. What you hear comes from the bridge.

### Conversation with Groki

Goal: talk with Groki over several turns from the Echo.

With the skill open:

1. Say "conversemos", "hablemos", "conversemos con Groki", "hablemos con Groki", "quiero conversar con Groki", or "quiero hablar con Groki".
2. Alexa says "¿Qué hago?" and keeps the microphone open.
3. Say your phrase. Alexa reads what Groki answers. If the conversation continues, it waits for the next turn.
4. If Groki asks for a confirmation, say "sí" or "no". If you say nothing, Alexa asks "¿Sí o no?"
5. If you say nothing on a normal turn, Alexa asks "¿Qué hago?" again.
6. To close, say pause, stop, or cancel. Alexa closes the skill. You can also say only "gracias", "listo", "chau", "adiós", or "salir". You hear "Hasta luego." and Alexa closes. If Groki is waiting for a yes or a no, those goodbyes do not close: say "sí" or "no". If about 90 seconds pass with no speech, the conversation is forgotten and the next phrase starts another one.

If a written story, a game, or an activity was open, Alexa first pauses what is open and then starts the conversation. For a game or an activity, that pause is saved and you can resume it later. A story is cut, as when you say pause. If the pause succeeds, you hear "¿Qué hago?"

If the pause cannot be saved, you hear "No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar." The story, the game, or the activity stays open.

If Alexa does not know which Echo the request came from, you hear "No pude abrir la conversación." If a story, a game, or an activity was open, that stays open.

During the conversation:

- "sí" or "no" counts as your answer to Groki.
- Resume sends "sigue" to Groki.
- Asking for help, or saying something that is not understood, makes Alexa ask "¿Qué hago?" again.
- A control, sleep, wake, or mission is not carried out inside the conversation. You hear "Eso no lo puedo hacer desde Alexa."
- A request counts as a turn and you hear the answer on the Echo. A notice is not spoken: you hear "Eso no lo puedo hacer desde Alexa." For a notice, close the conversation and ask for it outside.
- If you ask for a song, a story, a game, or to open the activity, you leave the conversation and that starts.

If your phrase is longer than 240 characters, you hear "Eso es muy largo. Dilo más corto." and the microphone stays open. If the bridge does not answer, you hear "El puente no me respondió. Di sigue para ver si ya está."

Outside the conversation, "sí" and "no" still follow the story, the game, or the activity. If nothing is open, you hear "No te entendí. Pide una canción, un control de Groki, hora de dormir, buenos días, modo misión, o un juego."

You should hear "¿Qué hago?" when you open the conversation, and Groki's answer on each turn.

Pending: this repository does not include the bridge. Conversation works only if that service handles the turns. What Groki says comes from the bridge. A game or an activity paused to converse can be resumed later, like any other saved pause.

### Pause and resume

1. During a game or an activity, say pause. If it is saved, you hear "En pausa."
2. If it cannot be saved, you hear "No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar."
3. Open the skill again and say resume. In a game, Alexa repeats the question, the clue, or "¿Seguimos?" In an activity, it returns to the wait if the activity is still open.
4. If you want to end it instead of continuing, open the skill and say stop or cancel. In a game you hear the score. In an activity you hear only what the bridge answers. Alexa does not add "Di respondo y luego tu respuesta." or "Di soy y luego tu nombre."

During a written story, if you say pause, stop, or cancel, Alexa cuts the story. After that it cannot be resumed. If you say "conversemos", Alexa also cuts the story and starts the conversation. While the story is waiting for your answer, resume continues it.

During a conversation, pause, stop, and cancel close the conversation. They do not save the conversation. Resume, with the conversation open, sends "sigue" to Groki.

If there is no conversation, story, game, activity, or saved pause, pause, stop, and cancel stop the audio.

You should hear "En pausa." when you pause a game or an activity, and the question or the wait when you resume.

Pending: this repository does not include the robot bridge. Songs, controls, games, notices, requests, activities, written stories, conversation, and pause work only if that service answers at `ROBOT_BRIDGE_URL`.

## Robot audio

Say "Alexa, pide a Chief que ponga la música del robot". With the bots skill already open, you can also say "pon un cuento" or "pon la música". The Echo asks the robot bridge, the service that hands it the audio, for the audio URL and plays it. You should hear that audio on the Echo. In the bots skill, asking for music does not ask Groki to dance.

Pause, stop, cancel, or resume with the usual Alexa controls.

If the bridge does not answer, you hear "No pude obtener el audio del puente." If the URL is not HTTPS or is not on the same website as the bridge, the same domain, you hear "Esa URL de audio no es válida." If there is nothing to resume, you hear "No hay audio para reanudar."

Pending: this repository does not include the robot bridge. Playback works only if that service returns an HTTPS URL on the same website as the bridge.

## Voice Monkey

Voice Monkey is optional. If you set `VOICE_MONKEY_URL`, `VOICE_MONKEY_TOKEN`, and `VOICE_MONKEY_DEVICE`, after a successful acknowledgement it may speak that same acknowledgement. Alexa does not wait for that call.

If the request mentions health, medicine, money, bank, family, or human resources, Alexa still speaks the acknowledgement and Voice Monkey does not get the notice.

## Read-only

Every webhook receives the request with `mode: "read-only"`. The service only labels the request. The bot routine has to look things up and answer in chat, and ask for confirmation in chat before sending, deleting, buying, accepting, or changing anything.

## Local development

```bash
cp .env.example .env
npm ci
npm test
npm run dev
npm run curl:fixtures
```

`MOCK_COS=1` skips the real send to the bot. `DEV_SKIP_VERIFY=1` lets unsigned sample requests through, locally only. Do not turn it on in production: the service will not start.

Cloudflare preview: `cp .dev.vars.example .dev.vars` and `npm run dev:worker`. If you test Groki in that preview, also put `ALEXA_GROKI_SKILL_ID` and `ROBOT_BRIDGE_URL` in `.dev.vars`.

## Security

- Every request checks Amazon's signature and timestamp. If that fails, the request is rejected.
- The skill ID for `/alexa` must match `SKILL_APPLICATION_ID`. The skill ID for `/alexa-groki` must match `ALEXA_GROKI_SKILL_ID`.
- URLs and keys live in Wrangler secrets, never in git.
- Audio is accepted only when it is HTTPS and on the same website as `ROBOT_BRIDGE_URL`.

## What it does not do

- It does not speak the bot's final answer aloud.
- It does not replace the "Alexa" wake word.
- It does not publish the skill to the store. It is meant as a private skill in Development.
- It does not implement the Bluetooth fallback with a phone.
- The Groki skill does not wake bots or send requests to Chief or Linxis.
- It does not include the robot bridge.
- It does not listen continuously without the "Alexa" wake word. Groki conversation uses the open microphone of each turn.

## License

MIT © 2026 Debbie O'Brien
