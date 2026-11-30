import * as repository from "../repository/contestRepository.js";
import crypto from "crypto";
import connection, { contestDispatchQueue } from "../../../config/queue.js"; 
import redisClient from "../../../config/redis.js"; 
import { updateLeaderboard } from "./rankingService.js";

// --- IMPORT UTILITIES ---
import { ApiError } from "../../../utils/ApiError.js";

// Strict language enforcement
const ALLOWED_LANGUAGES = ["cpp", "java", "python"];

// --- CREATE CONTEST SUBMISSION (Producer) ---
export const createContestSubmission = async ({ slug, problemSlug, language, code, userId } = {}) => {
    // Validate Contest Slug Format
    if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
        throw new ApiError(400, "Invalid contest slug format.");
    }

    // Validate Problem Slug Format
    if (!problemSlug || !/^[a-z0-9-]+$/.test(problemSlug)) {
        throw new ApiError(400, "Invalid problem slug format.");
    }

    // Normalize and Validate Language
    const normalizedLanguage = language?.toLowerCase().trim();
    if (!normalizedLanguage || !ALLOWED_LANGUAGES.includes(normalizedLanguage)) {
        throw new ApiError(400, `Unsupported language. Allowed: ${ALLOWED_LANGUAGES.join(", ")}`);
    }

    // Normalize and Validate Code
    const trimmedCode = code?.trim();
    if (!trimmedCode || trimmedCode.length < 5) {
        throw new ApiError(400, "Code is too short or empty.");
    }
    if (trimmedCode.length > 20000) {
        throw new ApiError(413, "Code exceeds 20KB limit.");
    }

    //  Circuit Breaker & Backpressure Guard
    const circuitOpen = await redisClient.get("circuit_breaker:judge0");
    if (circuitOpen) throw new ApiError(503, "Execution engine is temporarily pausing. Try again in 30s.");

    const waitingCount = await contestDispatchQueue.getWaitingCount();
    if (waitingCount > 5000) throw new ApiError(503, "System is at maximum capacity. Please try again shortly.");

    //  REDIS MUTEX LOCK: Double-Click Protection
    const lockKey = `lock:submit:${userId}:${problemSlug}`;
    const acquired = await redisClient.set(lockKey, "locked", { NX: true, EX: 5 });
    if (!acquired) throw new ApiError(429, "Please wait before submitting again.");

    try {
        // --- Contest Time & Existence Validation ---
        const contest = await repository.findSubmissionContest(slug);
        if (!contest) throw new ApiError(404, "Contest not found.");

        const now = new Date(); 
        if (now < new Date(contest.startTime)) throw new ApiError(400, "Contest has not started.");
        if (now > new Date(contest.endTime)) throw new ApiError(400, "Contest has ended. Submissions are closed.");

        // O(1) Registration Check
        const isRegistered = await repository.registrationExists(userId, contest._id);
        if (!isRegistered) throw new ApiError(403, "You are not registered for this contest.");

        // Problem Validation
        const problem = await repository.findSubmissionProblem(problemSlug);
        if (!problem) throw new ApiError(404, "Problem not found.");
        
        const isProblemInContest = contest.problems.some(p => p.problem.toString() === problem._id.toString());
        if (!isProblemInContest) throw new ApiError(400, "This problem is not part of this contest.");

        //  CODE HASHING & CACHING (The LeetCode Trick)
        const hashPayload = `${trimmedCode}-${normalizedLanguage}`;
        const codeHash = crypto.createHash("sha256").update(hashPayload).digest("hex");
        
        const cacheKey = `cache:sub:${problem._id}:${codeHash}`;
        const cachedResultStr = await redisClient.get(cacheKey);

        if (cachedResultStr) {
            //  CACHE HIT - Bypass BullMQ and Judge0 entirely
            const cachedResult = JSON.parse(cachedResultStr);
            
            const newSubmission = await repository.createSubmission({
                user: userId,
                problem: problem._id,
                contest: contest._id, 
                code: trimmedCode,
                language: normalizedLanguage,
                status: cachedResult.status,
                score: cachedResult.score,
                executionTime: cachedResult.executionTime,
                memoryUsed: cachedResult.memoryUsed,
                results: cachedResult.results,
                submissionTime: now
            });

            //  Update Leaderboard
            await updateLeaderboard(
                contest._id, userId, problemSlug, 
                cachedResult.status, cachedResult.score, now
            );

            //  FIX: PUBLISH TO WEBSOCKETS SO UI UPDATES INSTANTLY!
            await connection.publish("submission-events", JSON.stringify({
                userId, 
                submissionId: newSubmission._id, 
                status: cachedResult.status,
                score: cachedResult.score
            }));

            // Release lock
            await redisClient.del(lockKey);

            return { data: newSubmission, message: "Submission evaluated instantly (Cached)" };
        }

        //  CREATE QUEUED SUBMISSION
        const newSubmission = await repository.createSubmission({
            user: userId,
            problem: problem._id,
            contest: contest._id, 
            code: trimmedCode,
            language: normalizedLanguage,
            status: "Queued", 
            judge0Tokens: [],
            results: [],
            score: 0,
            submissionTime: now
        });

        //  PUSH TO ISOLATED CONTEST QUEUE
        await contestDispatchQueue.add("process-contest-submission", {
            submissionId: newSubmission._id.toString(),
            code: trimmedCode,
            language: normalizedLanguage,
            slug: problemSlug, 
            userId,
            isContest: true,       
            contestId: contest._id 
        }, { 
            jobId: newSubmission._id.toString(), 
            attempts: 3, 
            backoff: { type: 'exponential', delay: 1000 } 
        });

        return { data: { submissionId: newSubmission._id }, message: "Submission Queued for Evaluation", created: true };

    } catch (error) {
        await redisClient.del(lockKey); 
        throw new ApiError(error.statusCode || 500, error.message || "Submission failed");
    }
};

// --- GET CONTEST SUBMISSION STATUS (Read-Only Poller) ---
export const getContestSubmissionStatus = async ({ submissionId, userId } = {}) => {
    const submission = await repository.findOwnedSubmission(submissionId, userId);
    if (!submission) throw new ApiError(404, "Contest submission not found.");

    return { data: submission, message: "Submission status fetched successfully" };
};

// --- GET ALL SUBMISSIONS FOR A PROBLEM ---
export const getSubmissionsForProblem = async ({ slug, userId } = {}) => {
    const problem = await repository.findHistoryProblem(slug);
    if (!problem) throw new ApiError(404, "Problem not found.");

    const submissions = await repository.findOwnedProblemSubmissions(problem._id, userId); 

    return { data: submissions, message: "Submissions history fetched successfully" };
};
