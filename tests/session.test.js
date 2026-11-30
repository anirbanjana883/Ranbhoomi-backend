import assert from "node:assert/strict";
import { mock, test } from "node:test";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "test-only-session-secret-with-at-least-32-characters";
const id = "507f1f77bcf86cd799439011";
let user;
mock.module("../features/auth/repository/authRepository.js", {
  namedExports: { userRepository: { findById: async () => user } },
});
const { authenticateToken } = await import("../middleware/isAuth.js");
const { default: genToken } = await import("../config/token.js");

test("session verification accepts current tokens but rejects reset-revoked and deleted accounts", async () => {
  user = { _id: id, role: "user", tokenVersion: 2 };
  const token = genToken(id, "user", 2);
  assert.equal(await authenticateToken(token), user);
  user = { ...user, tokenVersion: 3 };
  await assert.rejects(authenticateToken(token), /Session revoked/);
  user = null;
  await assert.rejects(authenticateToken(token), /Session revoked/);
});

test("sessions reject tokens minted for other issuers and malformed user IDs", async () => {
  const wrongIssuer = jwt.sign({ userId: id }, process.env.JWT_SECRET, { issuer: "other", audience: "ranbhoomi-web" });
  await assert.rejects(authenticateToken(wrongIssuer));
  await assert.rejects(authenticateToken(genToken("not-an-id", "user")), /Invalid session/);
});
