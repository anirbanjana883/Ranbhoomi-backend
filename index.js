import { startRuntime } from "./runtime.js";

// Split deployment: run worker.js and scheduler.js as separate processes.
startRuntime("api");
