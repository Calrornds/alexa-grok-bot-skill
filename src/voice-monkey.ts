import type { VoiceMonkeyConfig } from "./config.js";

export function announceVoiceMonkey(
  config: VoiceMonkeyConfig | undefined,
  speech: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (!config) return Promise.resolve();
  const body = JSON.stringify({
    token: config.token,
    device: config.device,
    speech,
  });
  return fetchImpl(config.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body,
  }).then(
    () => undefined,
    () => undefined,
  );
}
