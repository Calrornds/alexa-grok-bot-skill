# MVP design — Alexa → Chief (+ Linxis)

Updated design. Carlos, 2026-12-20, Lima.

Fork of [debs-obrien/alexa-grok-bot-skill](https://github.com/debs-obrien/alexa-grok-bot-skill). This document describes the Worker and the private skill.

Spanish twin: [DISENO-MVP.md](./DISENO-MVP.md). Spoken examples stay in Spanish because that is what you say to Alexa.

## Pieces

- Alexa skill in **Development**. Invocation name: **Chief**.
- This Cloudflare Worker.
- Routines with a webhook on the active bots: Chief by default, Linxis by prefix. Other active bots join only when their webhook is in the environment map.
- Immediate spoken acknowledgement. Voice Monkey may speak a short notice when its variables are set. Detail stays in chat.

## Launch phrases (Amazon)

`abre`, `lanza`, `empieza`, `pregunta a`, `dile a`, `pídele a` + Chief.

Do not use «despierta»: Amazon does not offer it as a launch phrase.

## Examples

- «Alexa, dile a Chief qué hay para hoy» → Chief
- «Alexa, pregunta a Chief que Linxis: qué hay listo para revisar» → Linxis
- «Alexa, pregunta a Chief que Lingxis: qué hay listo para revisar» → Linxis
- «Alexa, pide a Chief que ponga la música del robot» → music station

## Routing

Chief by default.

Inside the request:

- `que Linxis: <request>` or `que Linxis <request>` → Linxis
- `que Lingxis: <request>` or `que Lingxis <request>` → Linxis
- `que <Bot>: <request>` or `que <Bot> <request>` → that bot, only when it is in the environment map

A prefix that does not match an active bot stays with Chief, with the full phrase.

Map from bot to webhook secrets. Secrets do not go in the repository.

Variables:

- Chief: `CHIEF_WEBHOOK_URL` / `CHIEF_WEBHOOK_KEY`, or the legacy pair `COS_WEBHOOK_URL` / `COS_WEBHOOK_KEY`
- Linxis: `LINXIS_WEBHOOK_URL` / `LINXIS_WEBHOOK_KEY`
- Other bots: `BOT_WEBHOOKS_JSON` or `<BOT>_WEBHOOK_URL` / `<BOT>_WEBHOOK_KEY` pairs

## What you hear

Acknowledgement: `Listo, <Bot> ya está en eso.`

Welcome, help, link error, and goodbye are in Spanish.

The wake payload carries `mode: "read-only"`. Sensitive topics (health, money, family, HR): chat only, without speaking aloud.

Voice Monkey is optional (`VOICE_MONKEY_URL`, `VOICE_MONKEY_TOKEN`, `VOICE_MONKEY_DEVICE`). The Worker fires the notice and does not wait for that call, so Alexa stays under the ~8 s limit.

## Music station — Plan A

The `grok-bot-robot` bridge runs on a VM with no Bluetooth. The robot ESP32-S3 has BLE only, no A2DP. Plan A uses this skill so the Echo Dot plays bridge audio over HTTPS with Alexa AudioPlayer. This path does not use Bluetooth.

`PlayRobotAudioIntent` asks the bridge for the current URL. `ROBOT_BRIDGE_URL` is the HTTPS URL of that lookup. The Worker sends `Authorization: Bearer <ROBOT_BRIDGE_TOKEN>` when a token is set, and `CF-Access-Client-Id` / `CF-Access-Client-Secret` when those are set. It may add `q` with the spoken request (music, story).

Bridge response:

```json
{ "url": "https://<bridge-origin>/...", "token": "<optional>" }
```

The Worker accepts `url` only with scheme `https` and the same origin as `ROBOT_BRIDGE_URL`. Any other URL is refused with a spoken message. Alexa receives `AudioPlayer.Play` with `playBehavior: REPLACE_ALL`, `offsetInMilliseconds: 0`, and a token equal to that validated URL.

Pause, stop, and cancel return `AudioPlayer.Stop`. Resume uses the AudioPlayer token and offset when the token is still an HTTPS URL on the bridge origin; otherwise it asks the bridge again.

`AudioPlayer.PlaybackStarted`, `PlaybackFinished`, `PlaybackStopped`, `PlaybackNearlyFinished`, and `PlaybackFailed` return 200 with a valid empty Alexa body.

## Music station — Plan B (fallback, outside this code)

An old phone at home receives bridge audio over the internet and passes it to the Echo Dot over Bluetooth. This repository does not implement Plan B.

## Out of the MVP

- Ongoing voice conversation.
- Publishing the skill.
- YouTube Music.
- Sending, buying, or deleting by voice.
- Plan B code.

## Build checklist

1. Webhooks on Chief, Linxis, and any other active bot in the map.
2. Worker secrets.
3. Interaction model, including `es-ES` and the AudioPlayer interface.
4. Publish the Worker on Cloudflare.
5. Test on the Echo: «Alexa, dile a Chief qué hay para hoy».
   You should hear: «Listo, Chief ya está en eso.»
