import Submission from "../model/submissionModel.js";
import Problem from "../../problems/model/problemModel.js";

export const findProblemId = (slug) =>
    Problem.findOne({ slug, isDeleted: { $ne: true } }).select("_id").lean();

export const markInternalError = (submissionId) =>
    Submission.findByIdAndUpdate(submissionId, { status: "Internal Error" });

export const findOwnedSubmission = (submissionId, userId) =>
    Submission.findOne({ _id: submissionId, user: userId })
        .select("-code -judge0Tokens") 
        .lean();

export const findProblemSubmissions = (problemId, userId) =>
    Submission.find({
        problem: problemId,
        user: userId
    })
    .select("status language createdAt score executionTime memoryUsed") 
    .sort({ createdAt: -1 }) 
    .limit(50) 
    .lean();

export const createSubmission = (data) => Submission.create(data);
