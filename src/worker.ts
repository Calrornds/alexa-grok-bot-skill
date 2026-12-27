import { loadConfig, type AppConfig, type EnvMap } from "./config.js";
import { handleHttpRequest } from "./http-app.js";

export type WorkerEnv = EnvMap & {
  NODE_ENV?: string;
  DEV_SKIP_VERIFY?: string;
  MOCK_COS?: string;
  COS_WEBHOOK_URL?: string;
  COS_WEBHOOK_KEY?: string;
  COS_WEBHOOK_TIMEOUT_MS?: string;
  SKILL_APPLICATION_ID?: string;
  ALEXA_GROKI_SKILL_ID?: string;
  PORT?: string;
};

export function configFromWorkerEnv(env: WorkerEnv): AppConfig {
  return loadConfig({
    ...env,
    NODE_ENV: env.NODE_ENV ?? "production",
  });
}

export type WorkerExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
};

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx?: WorkerExecutionContext,
  ): Promise<Response> {
    const config = configFromWorkerEnv(env);
    return handleHttpRequest(
      request,
      config,
      ctx ? (promise) => ctx.waitUntil(promise) : undefined,
    );
  },
};
