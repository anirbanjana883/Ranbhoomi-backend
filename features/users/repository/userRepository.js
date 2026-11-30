import User from "../model/userModel.js";
import AdminRequest from "../../admin/model/adminRequestModel.js";
import Submission from "../../submissions/model/submissionModel.js";
import "../../problems/model/problemModel.js";
import ContestRanking from "../../contests/model/contestRankingModel.js";

export const userRepository = {
  findUserById: (userId) => User.findById(userId),
  findSafeUserById: (userId) => User.findById(userId).select("-password"),
  findUserByUsername: (username) => User.findOne({ username }),
  findPublicUserByUsername: (username) => User.findOne({ username }).select(
    "name username description photoUrl github linkedin createdAt role subscriptionPlan"
  ),
  saveUser: (user) => user.save(),
  findPendingRequest: (userId) => AdminRequest.findOne({ userId, status: "pending" }),
  findSubmissions: (userId) => Submission.find({ user: userId })
    .populate("problem", "difficulty title slug")
    .sort({ createdAt: -1 }),
  findContestRankings: (userId) => ContestRanking.find({ "rankings.user": userId })
    .populate("contest", "title slug startTime"),
  findAcceptedSubmissions: (userId) => Submission.find({ user: userId, status: "Accepted" })
    .select("problem"),
};
