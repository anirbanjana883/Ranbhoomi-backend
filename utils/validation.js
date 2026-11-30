import { ApiError } from "./ApiError.js";
export function text(value, field, { min = 1, max = 200, pattern } = {}) {
  if (typeof value !== "string" || value.trim().length < min || value.trim().length > max || (pattern && !pattern.test(value.trim()))) throw new ApiError(400, `Invalid ${field}`);
  return value.trim();
}
export function pageQuery(query = {}, defaultLimit = 20) {
  const number = (value, fallback, maximum) => {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^\d+$/.test(value) || Number(value) < 1) throw new ApiError(400, "Invalid pagination");
    return Math.min(Number(value), maximum);
  };
  const page = number(query.page, 1, 10000);
  const limit = number(query.limit, defaultLimit, 100);
  return { page, limit, skip: (page - 1) * limit };
}
export function safeUser(user) {
  const value = user?.toObject ? user.toObject() : { ...user };
  for (const key of ["password", "resetOtp", "otpExpires", "isOtpVerified", "otpAttempts", "resetTokenHash", "resetTokenExpires", "tokenVersion", "__v"]) delete value[key];
  return value;
}
