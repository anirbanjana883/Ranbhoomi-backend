import User from "../../users/model/userModel.js";
const secrets = "+password +resetOtp +otpExpires +otpAttempts +resetTokenHash +resetTokenExpires +tokenVersion";
export const userRepository = {
  findByEmail: (email) => User.findOne({ email }).select(secrets),
  findById: (id) => User.findById(id).select("+tokenVersion"),
  usernameExists: (username) => User.exists({ username }),
  create: (data) => User.create(data),
  save: (user) => user.save(),
  consumeReset: (email, tokenHash, password) => User.findOneAndUpdate(
    { email, resetTokenHash: tokenHash, resetTokenExpires: { $gt: new Date() } },
    { $set: { password }, $inc: { tokenVersion: 1 }, $unset: { resetTokenHash: 1, resetTokenExpires: 1, resetOtp: 1, otpExpires: 1, isOtpVerified: 1 } }, { new: true },
  ),
};
