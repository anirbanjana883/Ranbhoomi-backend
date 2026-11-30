import sendMail from "../../../config/sendMail.js";
import { userRepository } from "../repository/authRepository.js";
import { createAuthService } from "./authService.js";
import { verifyGoogleIdentity } from "./identityService.js";

export const auth = createAuthService({ users: userRepository, mail: sendMail, verifyIdentity: verifyGoogleIdentity });
