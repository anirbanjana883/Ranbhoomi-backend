import genToken from "../../../config/token.js";
import { auth } from "../service/authRuntime.js";
import { asyncHandler } from "../../../utils/asyncHandler.js";

export const cookieOptions = () => ({
  httpOnly: true, secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax", path: "/",
});
const sessionResponse = (res, user, status = 200) => {
  res.cookie("token", genToken(user._id, user.role, user.tokenVersion || 0), { ...cookieOptions(), maxAge: 7 * 86400000 });
  return res.status(status).json(auth.safeUser(user));
};
export const signup = asyncHandler(async (req, res) => sessionResponse(res, await auth.signup(req.body), 201));
export const logIn = asyncHandler(async (req, res) => sessionResponse(res, await auth.login(req.body)));
export const googleAuth = asyncHandler(async (req, res) => sessionResponse(res, await auth.google(req.body)));
export const logOut = (req, res) => res.clearCookie("token", cookieOptions()).json({ message: "Signed out successfully" });
export const sendOtp = asyncHandler(async (req, res) => {
  await auth.sendOtp(req.body);
  res.json({ message: "If an account exists, a verification code has been sent" });
});
export const verifyOtp = asyncHandler(async (req, res) => {
  res.json({ message: "Verification complete", resetToken: await auth.verifyOtp(req.body) });
});
export const resetPassword = asyncHandler(async (req, res) => {
  await auth.resetPassword(req.body);
  res.clearCookie("token", cookieOptions()).json({ message: "Password reset successfully. Sign in with your new password" });
});
