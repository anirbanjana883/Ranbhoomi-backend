// Client-bearing modules must remain dynamic imports, after validation.
import { validateEnvironment } from "./config/env.js";

export function createLifecycle({ timeoutMs = 30000, exit = (code) => process.exit(code) } = {}) {
  const phases = [[], [], [], []];
  const forceClosers = [];
  let stopping = false;
  let shutdownPromise;
  let startup = Promise.resolve();
  let exitCode = 0;
  const add = (phase, name, close, force) => {
    phases[phase].push({ name, close });
    if (force) forceClosers.push(force);
  };
  const forceClose = () => {
    for (const close of forceClosers) {
      try { close(); } catch (error) { console.error("Forced cleanup failed:", error); }
    }
  };
  const attempt = async ({ name, close }) => {
    let timer;
    try {
      await Promise.race([
        Promise.resolve().then(close),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${name} shutdown timed out`)), Math.max(1, Math.floor(timeoutMs / 5)));
        }),
      ]);
    } catch (error) {
      exitCode = 1;
      console.error(`Failed to close ${name}:`, error);
    } finally { clearTimeout(timer); }
  };
  const shutdown = (reason, code = 0) => {
    exitCode = Math.max(exitCode, code);
    if (shutdownPromise) return shutdownPromise;
    stopping = true;
    console.log(`Shutting down: ${reason}`);
    // Referenced deadline also bounds an in-flight startup/import/connect.
    const deadline = setTimeout(() => {
      console.error("Shutdown deadline exceeded; forcing process exit.");
      forceClose();
      exit(1);
    }, timeoutMs);
    shutdownPromise = (async () => {
      await startup.catch(() => {});
      for (const phase of phases) await Promise.all(phase.map(attempt));
      forceClose();
      clearTimeout(deadline);
      exit(exitCode);
    })();
    return shutdownPromise;
  };
  return { add, shutdown, get stopping() { return stopping; }, setStartup(promise) { startup = promise; } };
}

function trackRedis(lifecycle, client, name) {
  lifecycle.add(2, name, async () => {
    if (client.status === "end") return;
    try { await client.quit(); } finally { client.disconnect(); }
  }, () => client.disconnect());
}

// Existing synchronous factories hide supplied Redis clients. Capture only
// their duplicate calls and always restore the shared client's method.
function withRedisTracking(connection, lifecycle, factory) {
  const duplicate = connection.duplicate;
  connection.duplicate = function (...args) {
    const client = duplicate.apply(this, args);
    trackRedis(lifecycle, client, "Redis duplicate");
    return client;
  };
  try { return factory(); } finally { connection.duplicate = duplicate; }
}

function trackCron(lifecycle, task) {
  const executions = new Set();
  let drained;
  const started = ({ execution }) => executions.add(execution.id);
  const finished = ({ execution }) => {
    executions.delete(execution.id);
    if (!executions.size) drained?.();
  };
  task.on("execution:started", started);
  task.on("execution:finished", finished);
  task.on("execution:failed", finished);
  lifecycle.add(0, "cron task", async () => {
    await task.stop();
    if (executions.size) await new Promise((resolve) => { drained = resolve; });
    await task.destroy();
    task.off("execution:started", started);
    task.off("execution:finished", finished);
    task.off("execution:failed", finished);
  }, () => task.stop());
}

async function boot(role, lifecycle) {
  const { default: mongoose } = await import("mongoose");
  lifecycle.add(3, "MongoDB", () => mongoose.disconnect());
  if (lifecycle.stopping) return;
  const { default: connectDb } = await import("./config/connectDB.js");
  if (lifecycle.stopping) return;
  await connectDb();
  if (lifecycle.stopping) return;

  let connection;
  if (role !== "scheduler") {
    // Register import-time resources before any feature imports can fail.
    const queues = await import("./config/queue.js");
    connection = queues.default;
    trackRedis(lifecycle, connection, "shared Redis");
    for (const [name, queue] of Object.entries(queues)) {
      if (name !== "default" && typeof queue?.close === "function") lifecycle.add(1, name, () => queue.close());
    }
    if (lifecycle.stopping) return;
  }

  if (role === "api" || role === "monolith") {
    const { default: http } = await import("node:http");
    if (lifecycle.stopping) return;
    const { default: app } = await import("./app.js");
    if (lifecycle.stopping) return;
    const server = http.createServer(app);
    const sockets = new Set();
    server.on("connection", (socket) => {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
    });
    lifecycle.add(0, "HTTP server", () => new Promise((resolve, reject) => {
      server.close((error) => error && error.code !== "ERR_SERVER_NOT_RUNNING" ? reject(error) : resolve());
      server.closeIdleConnections?.();
    }), () => {
      server.closeAllConnections?.();
      for (const socket of sockets) socket.destroy();
    });
    const { initSockets, flushSocketState } = await import("./sockets/socketManager.js");
    if (lifecycle.stopping) return;
    const io = initSockets(server);
    lifecycle.add(0, "Socket.IO", async () => {
      await new Promise((resolve, reject) => {
        io.close((error) => error && error.code !== "ERR_SERVER_NOT_RUNNING" ? reject(error) : resolve());
      });
      await flushSocketState();
    }, () => io.disconnectSockets(true));
    const { setupRedisSubscriber } = await import("./sockets/pubsubService.js");
    if (lifecycle.stopping) return;
    withRedisTracking(connection, lifecycle, () => setupRedisSubscriber(io));
    server.on("error", (error) => {
      console.error("HTTP server error:", error);
      void lifecycle.shutdown("HTTP server error", 1);
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(Number(process.env.PORT || 5000), () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
    if (lifecycle.stopping) return;
  }

  if (role === "worker" || role === "monolith") {
    const factories = [
      ["./features/submissions/worker/dispatchWorker.js", "initDispatchWorker"],
      ["./features/submissions/worker/pollingWorker.js", "initPollingWorker"],
      ["./features/contests/worker/contestDispatchWorker.js", "initContestDispatchWorker"],
      ["./features/contests/worker/contestPollingWorker.js", "initContestPollingWorker"],
    ];
    for (const [path, name] of factories) {
      const module = await import(path);
      if (lifecycle.stopping) return;
      const worker = withRedisTracking(connection, lifecycle, () => module[name]());
      lifecycle.add(0, name, () => worker.close());
    }
  }

  if (role === "scheduler" || role === "monolith") {
    const { default: cron } = await import("node-cron");
    if (lifecycle.stopping) return;
    const { initCronJobs } = await import("./jobs/cornJobs.js");
    if (lifecycle.stopping) return;
    const existing = new Set(cron.getTasks().keys());
    try { initCronJobs(); } finally {
      // Includes tasks created before a partial factory failure.
      for (const [id, task] of cron.getTasks()) {
        if (!existing.has(id)) trackCron(lifecycle, task);
      }
    }
  }
  console.log(`${role} runtime started`);
}

export function startRuntime(role) {
  try { validateEnvironment(role); } catch (error) {
    console.error("Invalid environment:", error.message);
    process.exitCode = 1;
    return;
  }
  const lifecycle = createLifecycle({ timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS || 30000) });
  process.on("SIGINT", () => void lifecycle.shutdown("SIGINT"));
  process.on("SIGTERM", () => void lifecycle.shutdown("SIGTERM"));
  const startup = boot(role, lifecycle);
  lifecycle.setStartup(startup);
  void startup.catch((error) => {
    console.error(`Failed to start ${role}:`, error);
    return lifecycle.shutdown("startup failure", 1);
  });
  return lifecycle;
}
