import jwt from "jsonwebtoken";
export default function genToken(userId, role, tokenVersion = 0) {
  return jwt.sign({ userId: String(userId), role, tokenVersion }, process.env.JWT_SECRET, {
    expiresIn: "7d", algorithm: "HS256", issuer: "ranbhoomi", audience: "ranbhoomi-web",
  });
}

