import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
// Deployment variables win, then backend/.env, then legacy src/.env.
dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });
dotenv.config({ path: fileURLToPath(new URL("../src/.env", import.meta.url)), quiet: true });
export function validateEnvironment(role = "monolith") {
  if (!["api", "monolith", "worker", "scheduler"].includes(role)) throw new Error(`Unknown runtime role: ${role}`);
  const servesHttp = role === "api" || role === "monolith";
  const required = ["MONGODB_URL", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
  if (servesHttp) required.push("JWT_SECRET");
  if (role !== "scheduler" && process.env.NODE_ENV === "production") required.push("UPSTASH_REDIS_URL");
  const missing = required.filter((key) => !process.env[key]?.trim());
  if (missing.length) throw new Error(`Missing configuration: ${missing.join(", ")}`);
  if (servesHttp && process.env.JWT_SECRET.length < 32) throw new Error("JWT_SECRET must contain at least 32 characters");
  if (servesHttp && process.env.NODE_ENV === "production" && !process.env.FRONTEND_URL?.trim()) throw new Error("FRONTEND_URL is required in production");
  if (servesHttp && process.env.PORT !== undefined && (!/^\d+$/.test(process.env.PORT) || Number(process.env.PORT) < 1 || Number(process.env.PORT) > 65535)) throw new Error("PORT must be an integer between 1 and 65535");
  if (process.env.SHUTDOWN_TIMEOUT_MS !== undefined && (!/^\d+$/.test(process.env.SHUTDOWN_TIMEOUT_MS) || Number(process.env.SHUTDOWN_TIMEOUT_MS) < 1000 || Number(process.env.SHUTDOWN_TIMEOUT_MS) > 300000)) throw new Error("SHUTDOWN_TIMEOUT_MS must be an integer between 1000 and 300000");
}
export const allowedOrigins = () => [
  ...(process.env.FRONTEND_URL || "").split(","),
  ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:5173", "http://127.0.0.1:5173"]),
].map((value) => value.trim().replace(/\/$/, "")).filter(Boolean);
