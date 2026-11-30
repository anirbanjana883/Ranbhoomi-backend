import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { userRepository } from "../features/auth/repository/authRepository.js";

export async function authenticateToken(token) {
  const decoded = jwt.verify(token, process.env.JWT_SECRET, {
    algorithms: ["HS256"], issuer: "ranbhoomi", audience: "ranbhoomi-web",
  });
  if (!mongoose.isObjectIdOrHexString(decoded.userId)) throw new Error("Invalid session");
  const user = await userRepository.findById(decoded.userId);
  if (!user || (user.tokenVersion || 0) !== (decoded.tokenVersion || 0)) throw new Error("Session revoked");
  return user;
}
export default async function isAuth(req, res, next) {
  try {
    const token = req.cookies?.token;
    if (!token) return res.status(401).json({ success: false, message: "Sign in to continue" });
    const user = await authenticateToken(token);
    req.userId = String(user._id);
    req.userRole = user.role;
    req.user = user;
    next();
  } catch {
    res.status(401).json({ success: false, message: "Your session has expired. Sign in again" });
  }
}

