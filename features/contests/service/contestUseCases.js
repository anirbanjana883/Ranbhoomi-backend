import * as repository from "../repository/contestRepository.js";
import { randomBytes } from "crypto";
import redisClient from "../../../config/redis.js"; 
import * as rankingService from "./rankingService.js";

// --- IMPORT UTILITIES ---
import { ApiError } from "../../../utils/ApiError.js";

// --- CREATE CONTEST (Admin/Master Only) ---
export const createContest = async ({ title, description, startTime, endTime, problemIds, userId } = {}) => {
    const createdBy = userId;

    //  Basic Field Validation
    if (!title || !description || !startTime || !endTime) {
        throw new ApiError(400, "Title, description, start time, and end time are required.");
    }

    //  Strict Time Validation
    const start = new Date(startTime);
    const end = new Date(endTime);
    const now = new Date();

    if (start < now) {
        throw new ApiError(400, "Contest start time must be in the future.");
    }
    if (end <= start) {
        throw new ApiError(400, "Contest end time must be after the start time.");
    }

    //  Slug Generation & Uniqueness Check
    const slug = title.toLowerCase().trim().replace(/\s+/g, "-").replace(/[^\w-]+/g, "");
    
    const existingContest = await repository.findByTitleOrSlug(title, slug);
    if (existingContest) {
        throw new ApiError(400, "A contest with this title or slug already exists.");
    }

    //  Problem Array Validation
    if (!problemIds || !Array.isArray(problemIds) || problemIds.length === 0) {
        throw new ApiError(400, "At least one problem ID is required.");
    }

    // chekk: problems exist, are NOT published, and NOT deleted
    const validProblems = await repository.findUnpublishedProblems(problemIds);

    if (validProblems.length !== problemIds.length) {
        const validIds = validProblems.map(p => p._id.toString());
        const invalidIds = problemIds.filter(id => !validIds.includes(id));
        
        throw new ApiError(400, `Invalid selection. The following problems are either already published, deleted, or do not exist: ${invalidIds.join(", ")}`);
    }

    //  Map to schema structure
    const problems = problemIds.map((id) => ({ problem: id }));

    //  Create the Contest
    const newContest = await repository.createContest({
        title, 
        slug, 
        description, 
        startTime: start, 
        endTime: end, 
        problems, 
        createdBy
    });

    return { data: newContest, message: "Contest created securely and successfully." };
};

// --- CREATE PRIVATE CONTEST (Premium Users Only) ---
export const createPrivateContest = async ({ title, description, startTime, endTime, problemIds, userId } = {}) => {
  const createdBy = userId;

  if (!title || !startTime || !endTime) {
    throw new ApiError(400, "Title, start time, and end time are required.");
  }

  const inviteCode = randomBytes(3).toString("hex").toUpperCase();
  let rawSlug = title.toLowerCase().replace(/\s+/g, "-").replace(/[^\w-]+/g, "");
  const slug = `${rawSlug}-${inviteCode.toLowerCase()}`;

  if (!problemIds || !Array.isArray(problemIds) || problemIds.length === 0) {
    throw new ApiError(400, "At least one problem ID is required.");
  }

  const foundProblems = await repository.findProblemsByIds(problemIds);
  if (foundProblems.length !== problemIds.length) {
    const foundIds = foundProblems.map((p) => p._id.toString());
    const missingIds = problemIds.filter((id) => !foundIds.includes(id));
    throw new ApiError(400, `Invalid Problem IDs: ${missingIds.join(", ")}`);
  }

  const problems = problemIds.map((id) => ({ problem: id }));

  const newContest = await repository.createPrivateContest({
    title, slug, description: description || "Private Contest",
    startTime, endTime, problems, createdBy, visibility: "PRIVATE", inviteCode
  });



  return { data: { contestId: newContest._id, inviteCode, slug }, message: "Private contest created successfully" };
};

// --- UPDATE PRIVATE CONTEST (User Only) ---
export const updatePrivateContest = async ({ slug, title, description, startTime, endTime, problemIds, userId } = {}) => {

  const contest = await repository.findBySlug(slug);
  if (!contest) throw new ApiError(404, "Contest not found");

  if (contest.createdBy.toString() !== userId) {
    throw new ApiError(403, "You do not have permission to edit this contest.");
  }

  if (new Date() >= new Date(contest.startTime)) {
    throw new ApiError(400, "Cannot edit a contest that has already started.");
  }

  if (!problemIds || !Array.isArray(problemIds) || problemIds.length === 0) {
    throw new ApiError(400, "At least one problem ID is required.");
  }

  const foundProblems = await repository.findProblemsByIds(problemIds);
  if (foundProblems.length !== problemIds.length) {
    const foundIds = foundProblems.map((p) => p._id.toString());
    const missingIds = problemIds.filter((id) => !foundIds.includes(id));
    throw new ApiError(400, `Invalid Problem IDs: ${missingIds.join(", ")}`);
  }

  contest.title = title || contest.title;
  contest.description = description || contest.description;
  contest.startTime = startTime || contest.startTime;
  contest.endTime = endTime || contest.endTime;

  if (problemIds && problemIds.length > 0) {
    contest.problems = problemIds.map((id) => ({ problem: id }));
  }

  await repository.saveContest(contest);
  return { data: contest, message: "Contest updated successfully" };
};

// --- GET ALL CONTESTS (Public) ---
export const getAllContests = async () => {
  const now = new Date();
  const allContests = await repository.listContests();

  const upcoming = allContests.filter((c) => new Date(c.startTime) > now);
  const live = allContests.filter((c) => new Date(c.startTime) <= now && new Date(c.endTime) > now);
  const past = allContests.filter((c) => new Date(c.endTime) <= now);

  return { data: { upcoming, live, past }, message: "Contests fetched successfully" };
};

// --- GET SINGLE CONTEST DETAILS (Auth User) ---
export const getContestDetails = async ({ slug, userId } = {}) => {
  const contest = await repository.findDetailsBySlug(slug);

  if (!contest) throw new ApiError(404, "Contest not found.");

  let isRegistered = false;
  if (userId) {
    const registration = await repository.registrationExists(userId, contest._id);
    isRegistered = !!registration;
  }

  const contestObject = contest.toObject();
  contestObject.isRegistered = isRegistered;
  delete contestObject.registeredUsers; // Security cleanup

  return { data: contestObject, message: "Contest details fetched successfully" };
};

// --- REGISTER FOR CONTEST (Auth User) ---
export const registerForContest = async ({ slug, userId, inviteCode } = {}) => {
  const contest = await repository.findRegistrationContest(slug);
  if (!contest) throw new ApiError(404, "Contest not found.");

  if (new Date(contest.endTime) <= new Date()) {
    throw new ApiError(400, "Registration is closed. This contest has already ended.");
  }

  if (contest.visibility === "PRIVATE" || contest.visibility === "Private") {
    if (!inviteCode || inviteCode !== contest.inviteCode) {
      throw new ApiError(403, "Invalid or missing invite code");
    }
  }

  try {
    await repository.createRegistration(userId, contest._id);
    
    return { data: null, message: "Successfully registered for the arena!" };
  } catch (err) {
    if (err.code === 11000) {
      throw new ApiError(400, "You are already registered for this contest.");
    }
    throw err;
  }
};

// --- DELETE CONTEST (Admin/Master Only) ---
export const deleteContest = async ({ slug } = {}) => {
  try {
    return await repository.runTransaction(async (session) => {
    const contest = await repository.deleteBySlug(slug, session);
    if (!contest) throw new ApiError(404, "Contest not found.");

    await repository.deleteSubmissions(contest._id, session);
    await repository.deleteRegistrations(contest._id, session);

    
    return { data: null, message: "Contest deleted successfully." };
    });
  } catch (error) {
    throw new ApiError(error.statusCode || 500, error.message || "Failed to delete contest");
  }
};

// --- UPDATE CONTEST (Admin/Master Only) ---
export const updateContest = async ({ slug, title, description, startTime, endTime, problemIds } = {}) => {

  try {
    return await repository.runTransaction(async (session) => {
    const contest = await repository.findBySlugInSession(slug, session);
    if (!contest) throw new ApiError(404, "Contest not found.");

    if (!title || !description || !startTime || !endTime) {
      throw new ApiError(400, "Title, description, start time, and end time are required.");
    }

    let newSlug = contest.slug;
    if (title && title !== contest.title) {
      newSlug = title.toLowerCase().replace(/\s+/g, "-").replace(/[^\w-]+/g, "");
      const existing = await repository.findConflictingSlug(newSlug, contest._id, session);
      if (existing) {
        throw new ApiError(400, `Another contest already exists with the title/slug '${title}'.`);
      }
      contest.title = title;
      contest.slug = newSlug;
    }

    if (!problemIds || !Array.isArray(problemIds) || problemIds.length === 0) {
      throw new ApiError(400, "At least one problem ID is required.");
    }

    const foundProblems = await repository.findProblemsInSession(problemIds, session);
    if (foundProblems.length !== problemIds.length) {
      throw new ApiError(400, "Invalid problem IDs provided.");
    }

    contest.description = description;
    contest.startTime = startTime;
    contest.endTime = endTime;
    contest.problems = problemIds.map((id) => ({ problem: id }));

    await repository.saveContest(contest);

    return { data: contest, message: "Contest updated successfully." };
    });
  } catch (error) {
    throw new ApiError(error.statusCode || 500, error.message || "Failed to update contest");
  }
};

// --- MANUAL RANKING CALCULATION (Admin) ---
export const calculateRanking = async ({ slug } = {}) => {
  const contest = await repository.findBySlug(slug);
  if (!contest) throw new ApiError(404, "Contest not found.");

  const rankings = await rankingService.calculateContestRanking(contest._id, contest.startTime);

  const newRanking = await repository.saveRanking(contest._id, rankings);

  return { data: newRanking, message: "Rankings calculated successfully." };
};

// --- GET RANKING (Public - Decoupled Flow) ---
export const getRanking = async ({ slug } = {}) => {
    // 1. Check the Finalized Cache first (For past contests)
    const finalizedCacheKey = `leaderboard:${slug}:final`;
    const cachedData = await redisClient.get(finalizedCacheKey);
    if (cachedData) {
        return { data: JSON.parse(cachedData), message: "Final Leaderboard served from Cache" };
    }

    const contest = await repository.findRankingContest(slug);
    if (!contest) throw new ApiError(404, "Contest not found.");

    // 2. If Contest is OVER and FINALIZED
    if (contest.isRankingsFinalized) {
        const savedRanking = await repository.findPopulatedRanking(contest._id);

        if (savedRanking) {
            await redisClient.set(finalizedCacheKey, JSON.stringify(savedRanking), { EX: 3600 });
            return { data: savedRanking, message: "Final Leaderboard fetched" };
        }
    } 

    const contestIdString = contest._id.toString();

    //  3. IF CONTEST IS LIVE: Fetch the Live Redis Leaderboard
    const liveRankings = await rankingService.getLiveLeaderboard(contestIdString);
    
    return { data: { 
        contest: contestIdString, 
        rankings: liveRankings 
    }, message: "Live Leaderboard fetched" };
};
