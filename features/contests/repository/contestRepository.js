import mongoose from "mongoose";
import Contest from "../model/contestModel.js";
import ContestRanking from "../model/contestRankingModel.js";
import ContestRegistration from "../model/contestRegistrationModel.js";
import ContestSubmission from "../model/contestSubmissionModel.js";
import Problem from "../../problems/model/problemModel.js";
import User from "../../users/model/userModel.js";

// Query projections, population, ordering and session binding live here.

export const findContestStartTime = (contestId) =>
  Contest.findById(contestId).select("startTime").lean();

export const findSubmissionsForRanking = (contestId) =>
  ContestSubmission.find({ contest: contestId })
    .select("user problem status createdAt score")
    .sort({ createdAt: 1 })
    .lean();

export const populateRankingUsers = (rankings) =>
  User.populate(rankings, { path: "user", select: "username name photoUrl" });

export const findLeaderboardUsers = (userIds) =>
  User.find({ _id: { $in: userIds } })
    .select("name username photoUrl")
    .lean();

export const findEndedUnfinalized = (now) =>
  Contest.find({
    endTime: { $lte: now },
    isRankingsFinalized: { $ne: true },
  }).lean();

export const saveFinalRanking = (contestId, finalRankings) =>
  ContestRanking.findOneAndUpdate(
      { contest: contestId },
      {
        contest: contestId,
        rankings: finalRankings,
        calculatedAt: new Date(),
      },
      { upsert: true, new: true }
    );

export const markRankingsFinalized = (contestId) =>
  Contest.updateOne(
      { _id: contestId },
      { $set: { isRankingsFinalized: true } }
    );

export const findEndedUnpublished = (now, session) =>
  Contest.find({
        endTime: { $lte: now },
        problemsPublished: false 
      }).session(session).lean();

export const publishProblems = (problemIdsToPublish, session) =>
  Problem.updateMany(
          { _id: { $in: problemIdsToPublish } },
          { $set: { isPublished: true, updatedAt: new Date() } }, 
          { session }
        );

export const markProblemsPublished = (contestIds, session) =>
  Contest.updateMany(
        { _id: { $in: contestIds } },
        { $set: { problemsPublished: true } },
        { session }
      );

export const findByTitleOrSlug = (title, slug) =>
  Contest.findOne({ $or: [{ title }, { slug }] }).lean();

export const findUnpublishedProblems = (problemIds) =>
  Problem.find({ 
        _id: { $in: problemIds },
        isPublished: false,
        isDeleted: { $ne: true }
    }).select("_id").lean();

export const createContest = (data) =>
  Contest.create(data);

export const findProblemsByIds = (problemIds) =>
  Problem.find({ _id: { $in: problemIds } }).select("_id");

export const findBySlug = (slug) =>
  Contest.findOne({ slug });

export const listContests = () =>
  Contest.find({})
    .select("title slug description startTime endTime visibility")
    .sort({ startTime: -1 });

export const findDetailsBySlug = (slug) =>
  Contest.findOne({ slug }).populate({
    path: "problems.problem",
    select: "title slug difficulty tags isPremium",
  });

export const registrationExists = (userId, contestId) =>
  ContestRegistration.exists({ user: userId, contest: contestId });

export const findRegistrationContest = (slug) =>
  Contest.findOne({ slug }).select("_id startTime endTime visibility inviteCode");

export const createRegistration = (userId, contestId) =>
  ContestRegistration.create({ user: userId, contest: contestId });

export const deleteBySlug = (slug, session) =>
  Contest.findOneAndDelete({ slug }).session(session);

export const deleteSubmissions = (contestId, session) =>
  ContestSubmission.deleteMany({ contest: contestId }).session(session);

export const deleteRegistrations = (contestId, session) =>
  ContestRegistration.deleteMany({ contest: contestId }).session(session);

export const findBySlugInSession = (slug, session) =>
  Contest.findOne({ slug }).session(session);

export const findConflictingSlug = (newSlug, contestId, session) =>
  Contest.findOne({ slug: newSlug, _id: { $ne: contestId } }).session(session);

export const findProblemsInSession = (problemIds, session) =>
  Problem.find({ _id: { $in: problemIds } }).session(session).select("_id");

export const saveRanking = (contestId, rankings) =>
  ContestRanking.findOneAndUpdate(
    { contest: contestId },
    { contest: contestId, rankings: rankings, calculatedAt: new Date() },
    { upsert: true, new: true }
  );

export const findRankingContest = (slug) =>
  Contest.findOne({ slug }).select("_id isRankingsFinalized").lean();

export const findPopulatedRanking = (contestId) =>
  ContestRanking.findOne({ contest: contestId })
            .populate("rankings.user", "name username photoUrl")
            .populate("rankings.problemResults.problem", "title slug difficulty")
            .lean();

export const findSubmissionContest = (slug) =>
  Contest.findOne({ slug }).select("_id startTime endTime problems").lean();

export const findSubmissionProblem = (problemSlug) =>
  Problem.findOne({ slug: problemSlug }).select("_id score").lean();

export const createSubmission = (data) =>
  ContestSubmission.create(data);

export const findOwnedSubmission = (submissionId, userId) =>
  ContestSubmission.findOne({ _id: submissionId, user: userId }).lean();

export const findHistoryProblem = (slug) =>
  Problem.findOne({ slug, isDeleted: { $ne: true } }).select("_id").lean();

export const findOwnedProblemSubmissions = (problemId, userId) =>
  ContestSubmission.find({ problem: problemId, user: userId })
        .select("status language score createdAt executionTime memoryUsed") 
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();

export const createPrivateContest = async (data) => {
  const contest = new Contest(data);
  await contest.save();
  return contest;
};

export const saveContest = (contest) => contest.save();

/** Explicit transaction semantics for contest editing and cascading deletion. */
export const runTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const result = await work(session);
    await session.commitTransaction();
    return result;
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
};

/** Preserve the driver's retry behavior for post-contest publishing. */
export const runRetryableTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
};
