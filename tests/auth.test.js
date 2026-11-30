import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthService, digest } from "../features/auth/service/authService.js";

const failure = (status) => (error) => error.statusCode === status;
test("signup rejects malformed email and weak passwords before persistence", async () => {
  const auth = createAuthService({ users: {}, mail() {}, verifyIdentity() {} });
  await assert.rejects(auth.signup({ name: "Coder", email: "bad", password: "password123" }), failure(400));
  await assert.rejects(auth.signup({ name: "Coder", email: "coder@example.com", password: "short" }), failure(400));
});

test("public auth responses never expose password-reset or session secrets", () => {
  const original = { name: "Coder", password: "hash", resetOtp: "hash", otpAttempts: 2, otpExpires: new Date(), resetTokenHash: "secret", resetTokenExpires: new Date(), tokenVersion: 9, isOtpVerified: true, __v: 1 };
  const auth = createAuthService({ users: {} });
  assert.deepEqual(auth.safeUser(original), { name: "Coder" });
  assert.equal(original.tokenVersion, 9);
});

test("OTP failures consume attempts; exhausted challenges cannot reach persistence", async () => {
  let saves = 0;
  const user = { resetOtp: digest("123456"), otpExpires: new Date(Date.now() + 60000), otpAttempts: 4 };
  const auth = createAuthService({ users: { findByEmail: async () => user, save: async () => saves++ } });
  await assert.rejects(auth.verifyOtp({ email: "coder@example.com", otp: "654321" }), failure(400));
  assert.equal(user.otpAttempts, 5);
  await assert.rejects(auth.verifyOtp({ email: "coder@example.com", otp: "123456" }), failure(400));
  assert.equal(saves, 1);
});

test("successful OTP verification clears the challenge and stores only a reset-token digest", async () => {
  const user = { resetOtp: digest("123456"), otpExpires: new Date(Date.now() + 60000) };
  const auth = createAuthService({ users: { findByEmail: async () => user, save: async () => {} } });
  const token = await auth.verifyOtp({ email: "coder@example.com", otp: "123456" });
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(user.resetTokenHash, digest(token));
  assert.equal(user.resetOtp, undefined);
  await assert.rejects(auth.verifyOtp({ email: "coder@example.com", otp: "123456" }), failure(400));
});

test("unverified Google identities never reach account lookup", async () => {
  const error = new Error("Invalid identity");
  const auth = createAuthService({ users: {}, verifyIdentity: async () => { throw error; } });
  await assert.rejects(auth.google({ idToken: "forged" }), (received) => received === error);
});
