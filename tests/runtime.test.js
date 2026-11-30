import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createLifecycle } from "../runtime.js";
import { validateEnvironment } from "../config/env.js";

test("shutdown is idempotent and drains producers before dependencies", async () => {
  const events = [];
  const runtime = createLifecycle({ exit: (code) => events.push(`exit:${code}`) });
  for (let phase = 0; phase < 4; phase++) runtime.add(phase, `phase ${phase}`, async () => events.push(phase));
  const shutdown = runtime.shutdown("SIGTERM");
  assert.equal(runtime.stopping, true);
  assert.equal(runtime.shutdown("SIGINT"), shutdown);
  await shutdown;
  assert.deepEqual(events, [0, 1, 2, 3, "exit:0"]);
});

test("failed and hung closes do not skip later resources", async () => {
  const events = [];
  const runtime = createLifecycle({ timeoutMs: 100, exit: (code) => events.push(code) });
  runtime.add(0, "failed worker", () => { throw new Error("expected failure"); });
  runtime.add(0, "hung worker", () => new Promise(() => {}));
  runtime.add(1, "queue", () => events.push("queue"));
  runtime.add(2, "redis", () => events.push("redis"), () => events.push("disconnect"));
  runtime.add(3, "mongo", () => events.push("mongo"));
  await runtime.shutdown("SIGTERM");
  assert.deepEqual(events, ["queue", "redis", "mongo", "disconnect", 1]);
});

test("shutdown waits for startup resource registration and preserves failure status", async () => {
  const events = [];
  let finishStartup;
  const runtime = createLifecycle({ exit: (code) => events.push(code) });
  runtime.setStartup(new Promise((resolve) => { finishStartup = resolve; }));
  const shutdown = runtime.shutdown("SIGTERM");
  runtime.add(3, "late MongoDB", () => events.push("mongo"));
  runtime.shutdown("startup failure", 1);
  finishStartup();
  await shutdown;
  assert.deepEqual(events, ["mongo", 1]);
});

test("hard deadline bounds a stuck startup", async () => {
  let exited;
  const exit = new Promise((resolve) => { exited = resolve; });
  let forced = false;
  const runtime = createLifecycle({ timeoutMs: 30, exit: exited });
  runtime.add(2, "redis", () => {}, () => { forced = true; });
  runtime.setStartup(new Promise(() => {}));
  void runtime.shutdown("SIGTERM");
  assert.equal(await exit, 1);
  assert.equal(forced, true);
});

test("role validation and deployed environment precedence", () => {
  const snapshot = { ...process.env };
  try {
    Object.assign(process.env, {
      NODE_ENV: "production", MONGODB_URL: "mongodb://unused/test",
      UPSTASH_REDIS_REST_URL: "https://unused.example", UPSTASH_REDIS_REST_TOKEN: "unused",
    });
    for (const key of ["JWT_SECRET", "FRONTEND_URL", "UPSTASH_REDIS_URL", "PORT", "SHUTDOWN_TIMEOUT_MS"]) delete process.env[key];
    assert.doesNotThrow(() => validateEnvironment("scheduler"));
    assert.throws(() => validateEnvironment("worker"), /UPSTASH_REDIS_URL/);
    process.env.UPSTASH_REDIS_URL = "rediss://unused.example";
    assert.doesNotThrow(() => validateEnvironment("worker"));
    assert.throws(() => validateEnvironment("api"), /JWT_SECRET/);
    process.env.JWT_SECRET = "x".repeat(32);
    process.env.FRONTEND_URL = "https://unused.example";
    assert.doesNotThrow(() => validateEnvironment("monolith"));
    process.env.PORT = "garbage";
    assert.throws(() => validateEnvironment("api"), /PORT/);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in snapshot)) delete process.env[key];
    Object.assign(process.env, snapshot);
  }
});

test("all entry points reject invalid config before importing any clients", () => {
  for (const entry of ["index.js", "prod-server.js", "worker.js", "scheduler.js"]) {
    // Empty externally supplied values must not be replaced by local dotenv files.
    const result = spawnSync(process.execPath, [fileURLToPath(new URL(`../${entry}`, import.meta.url))], {
      env: { ...process.env, MONGODB_URL: "", JWT_SECRET: "", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" },
      encoding: "utf8", timeout: 5000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Invalid environment: Missing configuration:/);
    assert.equal(result.stdout, "");
  }
});
