# MVP design: Alexa and Chief, with Linxis and Groki

Updated design. Carlos, 2026-12-30, Lima.

Fork of [debs-obrien/alexa-grok-bot-skill](https://github.com/debs-obrien/alexa-grok-bot-skill). This document describes the Cloudflare service and the private skills, as you install and use them.

Spanish twin: [DISENO-MVP.md](./DISENO-MVP.md). Quick start: [README.en.md](../README.en.md). Spoken examples stay in Spanish because that is what you say to Alexa.

## Contents

- [Pieces](#pieces)
- [Launch phrases](#launch-phrases-amazon)
- [Examples](#examples)
- [Routing](#routing)
- [What you hear](#what-you-hear)
- [Voice Monkey](#voice-monkey)
- [Groki skill](#groki-skill)
- [Groki written stories](#groki-written-stories)
- [Notice and request to Groki](#notice-and-request-to-groki)
- [Groki games](#groki-games)
- [Shared activities](#shared-activities)
- [Groki conversation](#groki-conversation)
- [Groki pause](#groki-pause)
- [Music station, Plan A](#music-station-plan-a)
- [Audio controls](#audio-controls)
- [Music station, Plan B](#music-station-plan-b-fallback-outside-this-code)
- [Build checklist](#build-checklist)
- [Out of the MVP](#out-of-the-mvp)
- [Pending](#pending)

## Pieces

- Two Alexa skills in **Development**, served by the same service. The bots skill uses the invocation name **Chief** (`chief`) and `POST /alexa`. The Groki skill uses the invocation name **mi groki** and `POST /alexa-groki`, with package `skill-package-groki/`.
- Bots package languages: `es-ES`, `en-US`, and `en-GB`. The Groki package in this repository only includes `es-ES`. In the bots skill, even if the Echo is in English, the phrases come out in Spanish.
- Audio Player turned on in each skill, so the Echo can play audio.
- This Cloudflare service.
- Routines with a webhook, the address where the bot receives the notice, on Chief and, if you configure it, on Linxis. Other bots join when you set their webhook URL.
- Robot bridge at `ROBOT_BRIDGE_URL`, if you will use music, Groki, the games, a notice, a request, an activity, a written story, conversation, or pause.
- Immediate spoken acknowledgement in the bots skill. Voice Monkey may speak that acknowledgement when its three variables are set. Detail stays in chat.

## Launch phrases (Amazon)

`abre`, `lanza`, `empieza`, `pregunta a`, `dile a`, `pídele a` + Chief.

For Groki, the same Amazon phrases + mi groki. Example: «Alexa, abre mi groki».

Do not use «despierta»: Amazon does not offer it as a launch phrase. In the Groki skill, «despierta a Groki» is said with the skill already open.

## Examples

- «Alexa, dile a Chief qué hay para hoy»: Chief
- «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar»: Linxis
- «Alexa, pregunta a Chief que Lingxis: qué hay listo para revisar»: Linxis
- «Alexa, pide a Chief que ponga la música del robot»: music station
- «Alexa, abre mi groki»: Groki skill
- With the Groki skill open, «pon la música»: song with dance
- With the Groki skill open, «pon un cuento de Nemo»: written story
- With the Groki skill open, «dile a Groki que diga ya está la cena»: notice
- With the Groki skill open, «pregúntale a Groki qué hora es»: request
- With the Groki skill open, «actividad con Groki»: shared activity
- With the Groki skill open, «conversemos»: conversation of several turns

## Routing

Chief by default.

The service reads the prefix at the start of the request, with unaccented `que`. If you say `qué Linxis: …`, the whole request goes to Chief.

Inside the request:

- `que Linxis: <request>` or `que Linxis <request>`: Linxis
- `que Lingxis: <request>` or `que Lingxis <request>`: Linxis
- `que <Bot>: <request>` or `que <Bot> <request>`: that bot, only when it is configured

If the prefix matches, the bot receives only the rest of the request. If you say the prefix and nothing else, Alexa asks «¿Qué le pido a Chief?», even if you named Linxis.

A prefix that does not match a configured bot stays with Chief, with the full phrase.

Chief and Linxis are always on the list, even if their webhook is missing. In production, if the chosen bot has no URL, Alexa says «No pude enlazar con el bot. Prueba otra vez desde la app.»

Secrets do not go in the repository. Which secret each bot uses:

Variables:

- Chief: `CHIEF_WEBHOOK_URL` / `CHIEF_WEBHOOK_KEY`, or the earlier pair `COS_WEBHOOK_URL` / `COS_WEBHOOK_KEY`
- Linxis: `LINXIS_WEBHOOK_URL` / `LINXIS_WEBHOOK_KEY`
- Other bots: `<BOT>_WEBHOOK_URL` / `<BOT>_WEBHOOK_KEY` pairs, for example `NEMO_WEBHOOK_URL`. The spoken name comes from that prefix.
- Or `BOT_WEBHOOKS_JSON`, with `url`, `key`, and `aliases` if needed

## What you hear

Acknowledgement: `Listo, <Bot> ya está en eso.`

Welcome: `Chief aquí. ¿Qué necesitas?`

Help: `Di un pedido para Chief. Para Linxis, empieza con que Linxis. Para música o un cuento del robot, pide que lo ponga.`

If it is not understood: `No te entendí. Pide algo a Chief, o pide música del robot.`

If the webhook fails: `No pude enlazar con el bot. Prueba otra vez desde la app.`

The request the bot receives carries `mode: "read-only"`. The bot has to look things up and answer in chat. Any send, delete, buy, or change needs confirmation in chat.

If the request mentions health, medicine, money, bank, family, or human resources, Alexa still speaks the acknowledgement. The Voice Monkey notice is not sent. The rule not to read the detail aloud is in the text the bot receives.

«Buenos días» in the bots skill still goes to Chief.

## Voice Monkey

Voice Monkey is optional. All three variables are required: `VOICE_MONKEY_URL`, `VOICE_MONKEY_TOKEN`, and `VOICE_MONKEY_DEVICE`.

After a successful acknowledgement, the service asks Voice Monkey to speak that same acknowledgement and does not wait for the reply, so Alexa stays under the roughly 8 second limit.

## Groki skill

Goal: talk to Groki from the Echo, without going through a bot.

`POST /alexa-groki` checks Alexa's signature and compares the skill ID with `ALEXA_GROKI_SKILL_ID`. If that variable is missing in production, it rejects everything. A bots-skill request is not accepted on `/alexa-groki`, and a Groki request is not accepted on `/alexa`, when both IDs are set and different.

The Groki skill does not call any bot webhook. The spoken name can be `groki`, `groky`, `groqui`, `grokibot`, or «el robot».

If you open the skill with no request, Alexa says «Groki aquí. ¿Qué necesitas?»

Help: `Pide una canción o un cuento, un control de Groki, hora de dormir, buenos días, modo misión, o un juego: Simón dice, trivia o búsqueda del tesoro.` That help does not name conversation. To converse, use the phrases in [Groki conversation](#groki-conversation).

If it is not understood: `No te entendí. Pide una canción, un control de Groki, hora de dormir, buenos días, modo misión, o un juego.`

Songs: song phrases look up `ROBOT_BRIDGE_URL`, which must point at `GET /alexa/canciones`, with `q` and `bailar=1`. «Pon un cuento» or «pon el cuento», without the written-story marks, looks up the same URL without `bailar`. Resume also does not add `bailar`. The HTTPS and same-website rules do not change. If audio fails, you hear «No pude obtener el audio del puente.» or «Esa URL de audio no es válida.»

If you already pasted the Groki model, paste it again from `skill-package-groki/interactionModels/custom/es-ES.json` and click **Build Model**. Without that model, Alexa does not recognise a notice, a request, an activity, the new story phrases, conversation, or «sí» or «no».

Control, sleep, wake, and mission use `POST /alexa/accion` on the same website as `ROBOT_BRIDGE_URL`, with `saludar`, `bailar`, `sentarse`, `foto`, `cara`, `dormir`, `despertar`, or `mision`. Sleep answers in a soft voice. Mission says «Atención. Modo misión espía activado.» and, in a low voice, «Groki entra en silencio.»

Bare «buenos días» in this skill wakes Groki.

During a conversation, a control, sleep, wake, or mission is not carried out. You hear «Eso no lo puedo hacer desde Alexa.» The detail is in [Groki conversation](#groki-conversation).

If Groki is not connected, you hear «Groki no está conectado.» If the bridge is not configured or fails, you hear «No pude hablar con Groki.»

If you ask for a face the skill does not recognise, Alexa asks «¿Qué cara quieres que ponga Groki?»

## Groki written stories

Goal: hear a written story when the request names Nemo, Los Thitos, Phoebe, a short story, or princesses.

With the skill open, say for example «pon un cuento de Nemo», «cuéntame un cuento de Los Thitos», «léeme un cuento de Phoebe», «un cuento cortito», or «pon un cuento de princesas». «reproduce un cuento…», «cuéntame un cuento…», «un cuento…», and «léeme un cuento…» also work when they name Nemo, Los Thitos, Phoebe, a short story, or princesses.

The skill asks the bridge for the text with `POST /alexa/cuento`. Alexa reads what the bridge returns, keeps the microphone open, and waits for your answer or for silence. Then the story continues.

So that it can also read a story that was already told, add «otra vez», «de nuevo», «repetir», or «repite» when you ask. For example: «pon un cuento de Nemo otra vez». If they have already heard all of them, Alexa asks «Ya les leí los cuentos que tenía. ¿Quieren que repita uno?»

«Pon un cuento» without naming Nemo, Los Thitos, Phoebe, a short story, or princesses still asks for the audio.

If you ask for help during the story, Alexa repeats the pause question. If you say pause, stop, or cancel, Alexa cuts the story with «Dejamos el cuento aquí. Otro día les cuento.» After that it cannot be resumed. While the story is waiting for your answer, resume continues it.

If you say «conversemos» or another conversation phrase during the story, the skill asks to pause the story and then opens the conversation. That story can no longer be continued. Alexa does not read the story goodbye: it says «¿Qué hago?» The detail is in [Groki conversation](#groki-conversation).

If the story cannot be read, you hear «No pude leer el cuento.»

You should hear the first part of the story and the question.

Pending: this repository does not include the story text. What you hear comes from the bridge.

## Notice and request to Groki

Goal: send a notice or a free request to the bridge, without going through a bot.

A notice is something Groki says out loud, exactly as you said it. A request is something Groki answers out loud. You hear both answers on Groki, not on the Echo.

With the skill open:

- Notice: «dile a Groki que diga…», «que Groki diga…», «avísale a Groki que…», or «manda un aviso a Groki…»
- Request: «pregúntale a Groki…» or «pídele a Groki…»

The skill sends the text to `POST /alexa/pedido`. If the bridge accepts it, you hear «Listo, se lo paso a Groki.» If the request is blocked, you hear «Eso no se puede pedir por Alexa.»

If the notice or the request arrives empty, you hear «Repite el aviso.» or «Repite el pedido.» and the microphone stays open. If the text is longer than 240 characters, you hear «Eso es muy largo para mandarlo a Groki.» If many arrive in a row, you hear «Groki recibió muchos pedidos seguidos. Prueba en un momento.»

You can send a notice or a request during a game or an activity. Once it is sent, Alexa closes the skill and that game or that activity no longer continues on the Echo. During a written story, the notice or the request counts as your answer to the story. During a conversation, a request counts as a turn on `POST /alexa/turno` and you hear the answer on the Echo. A notice sends «dile a groki que diga» and the bridge answers «Eso no lo puedo hacer desde Alexa.» For a notice, close the conversation and ask for it outside.

You should hear «Listo, se lo paso a Groki.»

## Groki games

Goal: play turn by turn with Groki, with the session open.

Games live only on `/alexa-groki`. When a game starts, Alexa keeps the session open and stores the game, the turn, the score, and the clue. What you say on the next turn is the answer. Simon says and trivia use `POST /alexa/juego`. Treasure uses `POST /alexa/tesoro` when you say «listo».

Start:

- «juguemos a Simón dice» or «Simón dice con Groki»
- «juguemos trivia», «concurso de trivia», or «trivia con Groki»
- «búsqueda del tesoro» or «juguemos a buscar el tesoro»

«Para», «terminar», «ya no», or stop close the game with «Juego terminado. Puntaje: …»

Asking for help during a game repeats the rules and keeps the session open.

Simon says: Alexa dictates one of nine orders. Sometimes the order does not include «Simón dice». Do the order only if it includes that phrase. Sometimes Groki gets it wrong and Alexa says «Groki se equivocó y puso cara de vergüenza.» Then it asks «¿Seguimos?» To continue: «sí», «seguimos», «sigue», «otra», or «dale». Each round you continue adds one point.

Trivia: five fixed questions about animals, countries, general history, and science. Alexa marks the answer without bots. It accepts capitals, accents, and some variants. At the end it says the score out of 5.

Treasure: three clues, in this order: something blue, a toy, something red. When you say «listo», the bridge looks and answers whether it found it, whether it did not, or whether it could not see well. Alexa does not read an extra detail from the bridge aloud.

If the bridge fails during a game, you hear the notice and the session stays open. A game in the bots skill does not start: that request goes to Chief.

During a game, «soy…», «respondo…», or «abre la actividad» do not open the activity. They stay in the game.

If you say «conversemos» or another conversation phrase during the game, the skill saves the game and then opens the conversation. The detail is in [Groki conversation](#groki-conversation).

## Shared activities

Goal: open an activity with Groki, join, answer, and leave, with the session open while the bridge waits.

A shared activity is a turn-based question game among Groki, Alexa, the robot app, and the speaker.

With the skill open:

1. Say «actividad con Groki», «sigamos la actividad», or «abre la actividad».
2. Alexa speaks what the bridge answers. If it waits for an answer, it adds «Di respondo y luego tu respuesta.»
3. If it asks for the name, it adds «Di soy y luego tu nombre.» Say «soy…», «me llamo…», «súmate a la actividad…», or «une a … a la actividad».
4. To answer, say «respondo…», «la respuesta es…», or «yo digo…».
5. Say «cómo va la actividad» or «a quién le toca en la actividad» to hear the status.
6. Say «sal de la actividad», «salir de la actividad», or «deja la actividad» to leave.

If you try to answer without opening the activity, you hear «Primero hay que abrir la actividad.» If the name or the answer arrives empty or too long, you hear «Repite el nombre.» or «Repite la respuesta.» The name allows up to 30 characters. The answer allows up to 240.

While it waits, asking for help or saying something that is not understood repeats «Di respondo…» or «Di soy…».

The skill uses `POST /alexa/actividad`. What Groki says on each turn comes from the bridge.

If you say «conversemos» or another conversation phrase while the activity is waiting, the skill saves that wait and then opens the conversation. The detail is in [Groki conversation](#groki-conversation).

You should hear what the bridge says. If it waits, you should hear «Di respondo y luego tu respuesta.» or «Di soy y luego tu nombre.»

Pending: this repository does not include the activity text. What you hear comes from the bridge.

## Groki conversation

Goal: talk with Groki over several turns from the Echo, with the session open.

With the skill open, say «conversemos», «hablemos», «conversemos con Groki», «hablemos con Groki», «quiero conversar con Groki», or «quiero hablar con Groki». Alexa says «¿Qué hago?» and keeps the microphone open. When it opens, the skill creates the conversation identifier and does not call the bridge.

If a written story, a game, or an activity wait was open, the skill first pauses what is open. For a story, it asks `POST /alexa/cuento` with `accion` `pausar`. The bridge closes that story session, so it can no longer be continued. Alexa does not read «Dejamos el cuento aquí. Otro día les cuento.»: it says «¿Qué hago?» For a game or an activity, it saves the pause with `POST /alexa/pausa` and you can resume it later. If the pause succeeds, the session stays only on the conversation and you hear «¿Qué hago?» If it cannot be saved, you hear «No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar.» and what was open stays open. If the device is missing, you hear «No pude abrir la conversación.» If a story, a game, or an activity was open, that stays open.

On each later turn, the skill sends `{sesion, aparato, texto}` to `POST /alexa/turno` and reads `decir`. A free turn sends what you said. «sí» sends «sí». «no» sends «no». Resume sends «sigue». A request sends the request text. A control sends a fixed phrase, for example «saluda» or «pon cara». A notice sends «dile a groki que diga». The bridge refuses those fixed control and notice phrases with «Eso no lo puedo hacer desde Alexa.»

If `seguir` is true, Alexa reads `decir` and waits. If there is silence, it asks «¿Sí o no?» when `confirmar` is true, and «¿Qué hago?» when it is false. If `seguir` is false, it reads `decir` and closes the session. If you say only «gracias», «listo», «chau», «adiós», or «salir», the bridge answers «Hasta luego.» and closes. If the bridge is waiting for a yes or a no, those goodbyes do not close: any answer other than «sí» counts as no. If about 90 seconds pass without a turn, the bridge forgets that conversation and the next phrase starts another one.

Pause, stop, or cancel close the conversation. Alexa says nothing. Asking for help, or a phrase that is not understood, makes Alexa ask «¿Qué hago?» again. If you ask for a song, a story, a game, or to open the activity, you leave the conversation and that starts.

If the text is longer than 240 characters, you hear «Eso es muy largo. Dilo más corto.» If the bridge does not answer, you hear «El puente no me respondió. Di sigue para ver si ya está.»

Outside the conversation, «sí» and «no» still follow the story, the game, or the activity. If nothing is open, you hear «No te entendí. Pide una canción, un control de Groki, hora de dormir, buenos días, modo misión, o un juego.» A request outside the conversation still goes to `POST /alexa/pedido`.

You should hear «¿Qué hago?» when you open the conversation, and Groki's answer on each turn.

Pending: this repository does not include the bridge. Conversation works only if that service handles `POST /alexa/turno`. What Groki says comes from the bridge. A game or an activity paused to converse can be resumed later, like any other saved pause.

## Groki pause

Goal: pause a game or an activity and continue later, cut a written story, or close a conversation.

Pause, stop, cancel, and resume on `/alexa-groki` look first at an open conversation. In that case, pause, stop, or cancel close the conversation and do not save a pause. Resume sends «sigue» to `POST /alexa/turno`. If there is no conversation, they look at an open written story, then an open game, then an activity wait, and if nothing is open they read `POST /alexa/pausa` with `accion` `leer` and `aparato` equal to `context.System.device.deviceId`. That route uses the same authentication as `POST /alexa/accion`. The body adds no fields outside `accion`, `aparato`, and, when saving, `pausa`.

During a written story, if you say pause, stop, or cancel, the skill asks to pause the story, Alexa says «Dejamos el cuento aquí. Otro día les cuento.», and the session closes. After that it cannot be resumed. If you say «conversemos», the skill also asks to pause the story and opens the conversation. Alexa says «¿Qué hago?» While the story is waiting for your answer, resume continues it.

If a game or an activity wait is open and you say pause, the skill saves the state with `accion` `guardar` and closes the session. If it cannot save, it says «No pude guardar la pausa. Seguimos aquí. Di «para» si quieres terminar.» and leaves the session open.

If nothing is open and a pause is saved: Pause says «En pausa.» and leaves the pause. Stop or Cancel end the saved game with the score, or leave the saved activity, close the session, and delete the pause. Resume of a saved game waits to delete the pause and repeats the question, the clue, or «¿Seguimos?». Resume of a saved activity asks for `accion` `estado`. If the activity is still open, it waits to delete the pause and returns to the wait. If the status is not open, it deletes the pause and resumes the audio.

If you stop or cancel an open game, the game ends with the score. If you stop or cancel an open activity, you leave that activity. In both cases the pause for that device is deleted. If a turn ends the game, it also deletes the pause.

Asking for a song, an audio story, a written story, a game, or an open activity deletes that device's pause. If opening the activity asks for the name, the pause stays until the activity is open. A failure to delete does not stop playback or continuation. Audio Player notices do not delete the pause. One device's pause is not read on another. The bridge deletes the pause after 30 minutes.

Each Groki request has a budget of 7.5 seconds. `POST /alexa/pausa` waits at most 1.5 seconds. Leave, status, open, and join use the smaller of `COS_WEBHOOK_TIMEOUT_MS` and what remains of the budget. If the session stays open, the skill waits for the delete. If the session closes because of Stop, Cancel, or new audio, the delete can continue after the response.

If there is no conversation, story, game, activity, or saved pause, pause, stop, and cancel stop the audio and Alexa says nothing. Resume continues the audio. If there is nothing to resume, you hear «No hay audio para reanudar.»

You should hear «En pausa.» when you pause a game or an activity, and the question or the wait when you resume.

## Music station, Plan A

The `grok-bot-robot` bridge runs on a virtual machine with no Bluetooth. The robot ESP32-S3 has only low-energy Bluetooth, not classic Bluetooth audio. Plan A uses this skill so the Echo Dot plays bridge audio over HTTPS. Alexa uses Audio Player for that playback. This path does not use Bluetooth.

When you ask for music or a story, the service looks up `ROBOT_BRIDGE_URL`. That URL must be HTTPS. If `ROBOT_BRIDGE_TOKEN` is set, it sends `Authorization: Bearer <ROBOT_BRIDGE_TOKEN>`. If they are set, it also sends `CF-Access-Client-Id` and `CF-Access-Client-Secret`. It adds `q` with what you said, for example music or a story.

Bridge response:

```json
{ "url": "https://<bridge-origin>/...", "token": "<optional>" }
```

Only an HTTPS `url` on the same website as `ROBOT_BRIDGE_URL` is accepted. Any other URL is refused and Alexa says «Esa URL de audio no es válida.» If the bridge does not answer, Alexa says «No pude obtener el audio del puente.»

If the URL is valid, Alexa receives the play order, replaces whatever was playing, starts at millisecond 0, and stores that same URL as the track mark. The bridge's optional `token` is not used for playback.

In the bots skill, asking for music does not add `bailar`. Groki's dance goes with songs in the Groki skill.

## Audio controls

In the bots skill, pause, stop, and cancel stop playback. Alexa says nothing.

In the Groki skill, if a conversation is open, pause, stop, or cancel close the conversation, and resume sends «sigue». If a written story, a game, or an activity wait is open, those orders follow that session. If nothing is open and a pause is saved, Pause says «En pausa.», and Stop or Cancel end what was saved. If there is no pause, they stop playback and Alexa says nothing. If a game is open, stop closes the game with the score.

Resume uses the mark and the point where the audio was, if that mark is still an HTTPS URL on the same website as the bridge. If not, it asks the bridge for the URL again and resumes at that same point. If that also fails, Alexa says «No hay audio para reanudar.»

Alexa's notices that audio started, finished, stopped, is about to finish, or failed get a valid empty response. This skill does not queue the next track.

## Music station, Plan B (fallback, outside this code)

An old phone at home receives bridge audio over the internet and passes it to the Echo Dot over Bluetooth. This repository does not implement Plan B.

## Build checklist

1. Create the Chief webhooks and, if you will use them, Linxis and any other bot.
2. Store the service secrets and put `SKILL_APPLICATION_ID` in `wrangler.toml`.
3. Paste the bots interaction model, including `es-ES`, and turn on Audio Player.
4. Publish the service on Cloudflare and, in the Alexa console, under Endpoint, HTTPS, paste `https://<your-worker>.<your-subdomain>.workers.dev/alexa`.
5. On the Test tab, type «dile a Chief qué hay para hoy».
   You should hear: «Listo, Chief ya está en eso.»
6. On the Echo, say «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar».
   You should hear: «Listo, Linxis ya está en eso.»
7. If you configured the bridge, say «Alexa, pide a Chief que ponga la música del robot».
   You should hear the audio on the Echo. Pause and resume to check the controls.
8. If you will use Groki, create the second skill, paste `skill-package-groki/`, turn on Audio Player, and put `ALEXA_GROKI_SKILL_ID` in `wrangler.toml`. Store `ROBOT_BRIDGE_URL` if it is not set yet.
9. Publish again and, in the Groki skill, paste `https://<your-worker>.<your-subdomain>.workers.dev/alexa-groki`.
10. On the Groki Test tab, type «abre mi groki».
    You should hear: «Groki aquí. ¿Qué necesitas?»
11. With the Groki skill open, say «dile a Groki que salude».
    You should hear: «¡Listo, Groki te saluda!»
12. Say «juguemos trivia».
    You should hear: «Concurso de trivia.» and the first question. Say «para» to close. You should hear the score.
13. With the Groki skill open, say «dile a Groki que diga hola».
    You should hear: «Listo, se lo paso a Groki.»
14. With the Groki skill open, say «conversemos».
    You should hear: «¿Qué hago?» Say a short phrase. You should hear Groki's answer. Say «para» to close.

## Out of the MVP

- Continuous listening without the «Alexa» wake word. Groki conversation uses the open microphone of each turn.
- Publishing the skill.
- YouTube Music.
- Sending, buying, or deleting by voice.
- Plan B code.
- The Groki skill talking to Chief or other bots.

## Pending

This repository does not include the robot bridge. Playback on the Echo works only if that service answers at `ROBOT_BRIDGE_URL` (`GET /alexa/canciones`) with an HTTPS URL on the same website.

Groki controls, routines, games, notices, requests, activities, written stories, conversation, and pause work only if that same bridge handles `POST /alexa/accion`, `POST /alexa/pedido`, `POST /alexa/juego`, `POST /alexa/tesoro`, `POST /alexa/actividad`, `POST /alexa/cuento`, `POST /alexa/turno`, and `POST /alexa/pausa`.

The Groki package in this repository only includes the `es-ES` model.
