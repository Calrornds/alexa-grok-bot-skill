# Alexa skill for Chief

Talk to your bots from an Amazon Echo. Say "Alexa, dile a Chief qué hay para hoy". Alexa answers "Listo, Chief ya está en eso." The detail arrives later in the bot chat.

This skill is for you if you install or use the Cloudflare service and an Echo. The invocation name is **Chief**. By default the request goes to Chief. You reach Linxis with the spoken prefix `que Linxis:` or `que Lingxis:`. You can also ask the Echo to play robot audio.

Spanish version: [README.md](./README.md). Spoken examples stay in Spanish because that is what you say to Alexa. The Echo still speaks Spanish even when the skill locale is English.

Guides:

- [Diseño y uso en español](./docs/DISENO-MVP.md)
- [Design and use in English](./docs/DISENO-MVP.en.md)

The [original walkthrough with Alexa console screenshots](https://debbie.codes/blog/talk-to-my-bots-through-alexa/) still helps you create the skill. The invocation name, language, and secrets in this copy no longer match that text. Follow the steps below.

## Why Alexa only acknowledges

Alexa has about 8 seconds for the final response. The bot webhook, the address where the bot receives the notice over the internet, only confirms that the routine woke. So Alexa speaks a short acknowledgement and the answer stays in chat.

Anyone near the Echo can talk to it. Alexa does not check who spoke. Every request is marked read-only. The bot has to honour that mark.

## Quick start

You need Node 22 or newer, a Cloudflare account, an Amazon developer account, and Chief's webhook URL and key. If you will use Linxis, robot music, or Voice Monkey, have those details too.

1. Create the skill in the [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask): Create Skill, Custom, Provision your own.
2. Paste the model from `skill-package/interactionModels/custom/es-ES.json`. The invocation name is `chief`.
3. Also add `en-US.json` and `en-GB.json` if your Echo is in English.
4. Under Interfaces, turn on Audio Player, Alexa's audio playback.
5. Save and click **Build Model**.
6. Copy the skill ID (`amzn1.ask.skill.…`).
7. Put that ID in `wrangler.toml`, under `[vars]`, key `SKILL_APPLICATION_ID`. It is not a secret. If it is missing, the service rejects every request.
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
11. In the console, Endpoint, HTTPS, paste `https://<your-worker>.<your-subdomain>.workers.dev/alexa`. Choose the SSL option for a subdomain with a wildcard certificate. Save.
12. On the Test tab, set Development. Type "dile a Chief qué hay para hoy". You should hear "Listo, Chief ya está en eso."

Before you try it: the skill language must match the Echo language, and the Echo must be on the same Amazon account. Otherwise Alexa will not find the skill.

Then, on the Echo: "Alexa, dile a Chief qué hay para hoy."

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

## Robot audio

Say "Alexa, pide a Chief que ponga la música del robot". With the skill already open, you can also say "pon un cuento" or "pon la música". The Echo asks the robot bridge, the service that hands it the audio, for the audio URL and plays it. You should hear that audio on the Echo.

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

Cloudflare preview: `cp .dev.vars.example .dev.vars` and `npm run dev:worker`.

## Security

- Every request checks Amazon's signature and timestamp. If that fails, the request is rejected.
- The skill ID must match `SKILL_APPLICATION_ID`.
- URLs and keys live in Wrangler secrets, never in git.
- Audio is accepted only when it is HTTPS and on the same website as `ROBOT_BRIDGE_URL`.

## What it does not do

- It does not speak the bot's final answer aloud.
- It does not replace the "Alexa" wake word.
- It does not publish the skill to the store. It is meant as a private skill in Development.
- It does not implement the Bluetooth fallback with a phone.

## License

MIT © 2026 Debbie O'Brien
