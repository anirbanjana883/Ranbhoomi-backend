import AdminRequest from "../model/adminRequestModel.js";
import User from "../../users/model/userModel.js";

export const adminRepository = {
  findPendingRequest: (userId) => AdminRequest.findOne({ userId, status: "pending" }),
  createRequest: (data) => AdminRequest.create(data),
  listPendingRequests: () => AdminRequest.find({ status: "pending" })
    .populate("userId", "name email role"),
  findRequestById: (requestId) => AdminRequest.findById(requestId),
  saveRequest: (request) => request.save(),
  findUserById: (userId) => User.findById(userId),
  findSafeUserById: (userId) => User.findById(userId).select("-password"),
  saveUser: (user) => user.save(),
  findOtherUsers: (userId) => User.find({ _id: { $ne: userId } })
    .select("name username email role photoUrl createdAt")
    .sort({ createdAt: -1 }),
};
