import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import validator from "validator";
import { ApiError } from "../../../utils/ApiError.js";
import { text, safeUser } from "../../../utils/validation.js";
export const digest = (value) => createHash("sha256").update(value).digest("hex");
const validateEmail = (value) => {
  const email = text(value, "email", { max: 254 }).toLowerCase();
  if (!validator.isEmail(email)) throw new ApiError(400, "Enter a valid email address");
  return email;
};
const validatePassword = (value) => {
  if (typeof value !== "string" || value.length < 8 || Buffer.byteLength(value) > 72) throw new ApiError(400, "Password must be at least 8 characters and at most 72 bytes");
  return value;
};
export function createAuthService({ users, mail, verifyIdentity }) {
  const usernameFor = async (name) => {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 35) || "coder";
    for (let attempt = 0; attempt < 10; attempt++) {
      const username = `${base}-${randomBytes(4).toString("hex")}`;
      if (!(await users.usernameExists(username))) return username;
    }
    throw new ApiError(503, "Unable to create username. Please retry");
  };
  return {
    async signup(body) {
      const name = text(body.name, "name", { max: 80 });
      const email = validateEmail(body.email);
      const password = validatePassword(body.password);
      if (await users.findByEmail(email)) throw new ApiError(409, "An account with this email already exists");
      return users.create({ name, email, username: await usernameFor(name), password: await bcrypt.hash(password, 12), role: "user" });
    },
    async login(body) {
      const email = validateEmail(body.email);
      const password = validatePassword(body.password);
      const user = await users.findByEmail(email);
      const fallback = "$2b$12$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";
      const match = await bcrypt.compare(password, user?.password || fallback);
      if (!user || !user.password || !match) throw new ApiError(401, "Invalid email or password");
      return user;
    },
    async sendOtp(body) {
      const email = validateEmail(body.email);
      const user = await users.findByEmail(email);
      if (!user) return;
      if (user.otpExpires && user.otpExpires.getTime() > Date.now() + 4 * 60 * 1000) return;
      const otp = String(randomInt(100000, 1000000));
      user.resetOtp = digest(otp);
      user.otpExpires = new Date(Date.now() + 5 * 60 * 1000);
      user.otpAttempts = 0;
      user.resetTokenHash = undefined;
      user.resetTokenExpires = undefined;
      user.isOtpVerified = false;
      await users.save(user);
      await mail(email, "Your Ranbhoomi verification code", `<p>Your verification code is <strong>${otp}</strong>. It expires in 5 minutes.</p>`, `Your verification code is ${otp}. It expires in 5 minutes.`);
    },
    async verifyOtp(body) {
      const email = validateEmail(body.email);
      const otp = text(body.otp, "verification code", { pattern: /^\d{6}$/ });
      const user = await users.findByEmail(email);
      if (!user?.resetOtp || !user.otpExpires || user.otpExpires <= new Date() || (user.otpAttempts || 0) >= 5) throw new ApiError(400, "Invalid or expired verification code");
      user.otpAttempts = (user.otpAttempts || 0) + 1;
      const expected = Buffer.from(user.resetOtp);
      const received = Buffer.from(digest(otp));
      if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
        await users.save(user);
        throw new ApiError(400, "Invalid or expired verification code");
      }
      const resetToken = randomBytes(32).toString("hex");
      user.resetTokenHash = digest(resetToken);
      user.resetTokenExpires = new Date(Date.now() + 10 * 60 * 1000);
      user.resetOtp = undefined;
      user.otpExpires = undefined;
      await users.save(user);
      return resetToken;
    },
    async resetPassword(body) {
      const email = validateEmail(body.email);
      const token = text(body.resetToken, "reset token", { pattern: /^[a-f0-9]{64}$/ });
      const password = validatePassword(body.password);
      const user = await users.consumeReset(email, digest(token), await bcrypt.hash(password, 12));
      if (!user) throw new ApiError(400, "Invalid or expired password reset. Request a new code");
    },
    async google(body) {
      const claims = await verifyIdentity(body.idToken);
      const email = validateEmail(claims.email);
      let user = await users.findByEmail(email);
      if (!user) {
        const name = text(claims.name || email.split("@")[0], "name", { max: 80 });
        user = await users.create({ name, email, username: await usernameFor(name), role: "user" });
      }
      return user;
    },
    safeUser,
  };
}
