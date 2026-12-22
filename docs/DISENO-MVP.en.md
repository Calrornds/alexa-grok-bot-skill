# MVP design: Alexa and Chief, with Linxis

Updated design. Carlos, 2026-12-22, Lima.

Fork of [debs-obrien/alexa-grok-bot-skill](https://github.com/debs-obrien/alexa-grok-bot-skill). This document describes the Cloudflare service and the private skill, as you install and use them.

Spanish twin: [DISENO-MVP.md](./DISENO-MVP.md). Quick start: [README.en.md](../README.en.md). Spoken examples stay in Spanish because that is what you say to Alexa.

## Contents

- [Pieces](#pieces)
- [Launch phrases](#launch-phrases-amazon)
- [Examples](#examples)
- [Routing](#routing)
- [What you hear](#what-you-hear)
- [Voice Monkey](#voice-monkey)
- [Music station, Plan A](#music-station-plan-a)
- [Audio controls](#audio-controls)
- [Music station, Plan B](#music-station-plan-b-fallback-outside-this-code)
- [Build checklist](#build-checklist)
- [Out of the MVP](#out-of-the-mvp)
- [Pending](#pending)

## Pieces

- Alexa skill in **Development**. Invocation name: **Chief** (`chief` in the model).
- Package languages: `es-ES`, `en-US`, and `en-GB`. Even if the Echo is in English, this skill speaks Spanish.
- Audio Player turned on in the skill, so the Echo can play audio.
- This Cloudflare service.
- Routines with a webhook, the address where the bot receives the notice, on Chief and, if you configure it, on Linxis. Other bots join when you set their webhook URL.
- Immediate spoken acknowledgement. Voice Monkey may speak that acknowledgement when its three variables are set. Detail stays in chat.

## Launch phrases (Amazon)

`abre`, `lanza`, `empieza`, `pregunta a`, `dile a`, `pídele a` + Chief.

Do not use «despierta»: Amazon does not offer it as a launch phrase.

## Examples

- «Alexa, dile a Chief qué hay para hoy»: Chief
- «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar»: Linxis
- «Alexa, pregunta a Chief que Lingxis: qué hay listo para revisar»: Linxis
- «Alexa, pide a Chief que ponga la música del robot»: music station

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

## Voice Monkey

Voice Monkey is optional. All three variables are required: `VOICE_MONKEY_URL`, `VOICE_MONKEY_TOKEN`, and `VOICE_MONKEY_DEVICE`.

After a successful acknowledgement, the service asks Voice Monkey to speak that same acknowledgement and does not wait for the reply, so Alexa stays under the roughly 8 second limit.

## Music station, Plan A

The `grok-bot-robot` bridge runs on a virtual machine with no Bluetooth. The robot ESP32-S3 has only low-energy Bluetooth, not classic Bluetooth audio. Plan A uses this skill so the Echo Dot plays bridge audio over HTTPS. Alexa uses Audio Player for that playback. This path does not use Bluetooth.

When you ask for music or a story, the service looks up `ROBOT_BRIDGE_URL`. That URL must be HTTPS. If `ROBOT_BRIDGE_TOKEN` is set, it sends `Authorization: Bearer <ROBOT_BRIDGE_TOKEN>`. If they are set, it also sends `CF-Access-Client-Id` and `CF-Access-Client-Secret`. It adds `q` with what you said, for example music or a story.

Bridge response:

```json
{ "url": "https://<bridge-origin>/...", "token": "<optional>" }
```

Only an HTTPS `url` on the same website as `ROBOT_BRIDGE_URL` is accepted. Any other URL is refused and Alexa says «Esa URL de audio no es válida.» If the bridge does not answer, Alexa says «No pude obtener el audio del puente.»

If the URL is valid, Alexa receives the play order, replaces whatever was playing, starts at millisecond 0, and stores that same URL as the track mark. The bridge's optional `token` is not used for playback.

## Audio controls

Pause, stop, and cancel stop playback. Alexa says nothing.

Resume uses the mark and the point where the audio was, if that mark is still an HTTPS URL on the same website as the bridge. If not, it asks the bridge for the URL again and resumes at that same point. If that also fails, Alexa says «No hay audio para reanudar.»

Alexa's notices that audio started, finished, stopped, is about to finish, or failed get a valid empty response. This skill does not queue the next track.

## Music station, Plan B (fallback, outside this code)

An old phone at home receives bridge audio over the internet and passes it to the Echo Dot over Bluetooth. This repository does not implement Plan B.

## Build checklist

1. Create the Chief webhooks and, if you will use them, Linxis and any other bot.
2. Store the service secrets and put `SKILL_APPLICATION_ID` in `wrangler.toml`.
3. Paste the interaction model, including `es-ES`, and turn on Audio Player.
4. Publish the service on Cloudflare and, in the Alexa console, under Endpoint, HTTPS, paste `https://<your-worker>.<your-subdomain>.workers.dev/alexa`.
5. On the Test tab, type «dile a Chief qué hay para hoy».
   You should hear: «Listo, Chief ya está en eso.»
6. On the Echo, say «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar».
   You should hear: «Listo, Linxis ya está en eso.»
7. If you configured the bridge, say «Alexa, pide a Chief que ponga la música del robot».
   You should hear the audio on the Echo. Pause and resume to check the controls.

## Out of the MVP

- Ongoing voice conversation.
- Publishing the skill.
- YouTube Music.
- Sending, buying, or deleting by voice.
- Plan B code.

## Pending

This repository does not include the robot bridge. Playback on the Echo works only if that service answers at `ROBOT_BRIDGE_URL` with an HTTPS URL on the same website.
