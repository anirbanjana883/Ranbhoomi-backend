import mongoose from "mongoose";
import Problem from "../model/problemModel.js";
import TestCase from "../model/testCaseModel.js";
import Submission from "../../submissions/model/submissionModel.js";

export const findPublicProblems = (filter, skip, limit) =>
    Problem.find(filter)
        .select("title slug difficulty tags companyTags createdAt isPremium executionStats")
        .sort({ isPublished: 1, createdAt: -1 }) 
        .skip(skip)
        .limit(limit)
        .lean();

export const findAdminProblems = (filter, skip, limit) =>
    Problem.find(filter)
        .select("title slug difficulty tags companyTags createdAt isPremium isPublished executionStats")
        .sort({ isDeleted: 1, createdAt: -1 }) 
        .skip(skip)
        .limit(limit)
        .lean();

export const findPublicProblemBySlug = (slug) =>
    Problem.findOne({ slug, isPublished: true, isDeleted: { $ne: true } })
        .populate({
            path: "testCases",
            match: { isSample: true },
            select: "input expectedOutput _id",
        })
        .select("-solution -driverCode")
        .lean();

export const findProblemForEdit = (slug) =>
    Problem.findOne({ slug, isDeleted: { $ne: true } })
        .populate({
            path: "testCases",
            select: "input expectedOutput isSample createdAt" 
        })
        .lean();

export const findDuplicateProblem = (title, generatedSlug, session) =>
    Problem.findOne({ $or: [{ title }, { slug: generatedSlug }] }).session(session);

export const findProblemForUpdate = (slug, session) =>
    Problem.findOne({ slug, isDeleted: { $ne: true } }).session(session);

export const findDuplicateSlug = (newSlug, problemId, session) =>
    Problem.findOne({ slug: newSlug, _id: { $ne: problemId } }).session(session);

export const softDeleteProblem = (slug) =>
    Problem.findOneAndUpdate(
        { slug }, 
        { isDeleted: true }, 
        { new: true }
    );

export const findProblemId = (slug) =>
    Problem.findOne({ slug, isDeleted: { $ne: true } }).select("_id").lean();

export const findTestCases = (problemId) =>
    TestCase.find({ problem: problemId })
        .select("input expectedOutput isSample createdAt")
        .sort({ createdAt: 1 }) 
        .lean();

export const findTestCaseCapacity = (slug) =>
    Problem.findOne({ slug, isDeleted: false }).select("_id maxTestCases").lean();

export const linkTestCaseWithinCapacity = (problemId, testCaseId) =>
    Problem.findOneAndUpdate(
        { 
            _id: problemId, 
            $expr: { $lt: [{ $size: "$testCases" }, "$maxTestCases"] } 
        },
        { $addToSet: { testCases: testCaseId } },
        { new: true }
    );

export const unlinkTestCase = (testCaseId, session) =>
    Problem.findOneAndUpdate(
            { testCases: testCaseId }, 
            { 
                $pull: { testCases: testCaseId },
                $set: { updatedAt: new Date() } 
            },
            { session, new: true }
        );

export const findProblemSolution = (slug) =>
    Problem.findOne({ slug, isDeleted: false })
        .select("_id solution isPublished")
        .lean();

export const findAcceptedSubmission = (problemId, userId) =>
    Submission.findOne({ problem: problemId, user: userId, status: "Accepted" }).lean();

export const findUnpublishedProblems = () =>
    Problem.find({ 
        isPublished: false, 
        isDeleted: { $ne: true } 
    })
    .select("_id title slug difficulty score")
    .lean();

export const startSession = () => mongoose.startSession();
export const newProblem = (data) => new Problem(data);
export const saveProblem = (problem, session) => problem.save({ session });
export const insertTestCases = (data, session) => TestCase.insertMany(data, { session });
export const newTestCase = (data) => new TestCase(data);
export const saveTestCase = (testCase) => testCase.save();
export const deleteTestCase = (id) => TestCase.findByIdAndDelete(id);
export const deleteTestCaseInSession = (id, session) => TestCase.findByIdAndDelete(id).session(session);
