import jwt from "jsonwebtoken";
import { ApiError } from "../../../utils/ApiError.js";
let certificates;
let expiresAt = 0;
export async function verifyGoogleIdentity(idToken) {
  const project = process.env.FIREBASE_PROJECT_ID;
  if (!project) throw new ApiError(503, "Google sign-in is not configured");
  if (typeof idToken !== "string" || idToken.length > 10000) throw new ApiError(401, "Invalid identity token");
  try {
    if (!certificates || Date.now() >= expiresAt) {
      const response = await fetch("https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com", { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error("Identity provider unavailable");
      certificates = await response.json();
      const maxAge = Number(response.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] || 300);
      expiresAt = Date.now() + Math.min(maxAge, 3600) * 1000;
    }
    const header = jwt.decode(idToken, { complete: true })?.header;
    if (!header || header.alg !== "RS256" || !Object.hasOwn(certificates, header.kid)) throw new Error("Invalid signing key");
    const claims = jwt.verify(idToken, certificates[header.kid], { algorithms: ["RS256"], audience: project, issuer: `https://securetoken.google.com/${project}` });
    if (!claims.sub || claims.sub.length > 128 || !claims.email_verified || claims.firebase?.sign_in_provider !== "google.com" || claims.auth_time > Date.now() / 1000) throw new Error("Unverified identity");
    return claims;
  } catch { throw new ApiError(401, "Google identity could not be verified"); }
}
