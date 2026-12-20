import type { VoiceMonkeyConfig } from "./config.js";

export function announceVoiceMonkey(
  config: VoiceMonkeyConfig | undefined,
  speech: string,
  fetchImpl: typeof fetch = fetch,
): void {
  if (!config) return;
  const body = JSON.stringify({
    token: config.token,
    device: config.device,
    speech,
  });
  void fetchImpl(config.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body,
  }).catch(() => undefined);
}
