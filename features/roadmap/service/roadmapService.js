import * as repository from '../repository/roadmapRepository.js';
import { ApiError } from '../../../utils/ApiError.js';

// GET ALL ROADMAPS
export const getAllRoadmaps = async () => {
    const roadmaps = await repository.listRoadmaps();

    return roadmaps;
};

//  GET ROADMAP & USER PROGRESS
export const getRoadmapData = async (input) => {
    const { roadmapId } = input;
    const userId = input.userId;

    if (!userId) throw new ApiError(401, "Unauthorized access.");

    const [template, progress] = await Promise.all([
        repository.findTemplate(roadmapId),
        repository.findProgress(userId, roadmapId)
    ]);

    if (!template) {
        throw new ApiError(404, "Roadmap template not found.");
    }

    const userState = progress || {
        solved: {}, bookmarked: {}, notes: {},
        stats: { totalSolved: 0, easy: 0, medium: 0, hard: 0 },
        activeDays: {}
    };

    return { template, progress: userState };
};

//  TOGGLE SOLVED STATUS
export const toggleSolvedStatus = async (input) => {
    const { roadmapId } = input;
    const { questionId, difficulty } = input;
    const userId = input.userId;

    if (!questionId || !roadmapId) {
        throw new ApiError(400, "Roadmap ID and Question ID are required");
    }

    // Safety: Prevent arbitrary payload injection into the stats object
    const allowedDiffs = ["basic", "easy", "medium", "hard"];
    const diffKey = allowedDiffs.includes(difficulty?.toLowerCase())
        ? difficulty.toLowerCase()
        : "medium";

    const today = new Date().toISOString().split('T')[0];

    // Fetch ONLY the specific question's current state and today's activity
    const currentProgress = await repository.findQuestionActivity(userId, roadmapId, questionId, today);

    const isCurrentlySolved = currentProgress?.solved?.[questionId];

    // Build the Atomic Update Query
    const updateQuery = {};

    // Toggle the specific question key
    if (isCurrentlySolved) {
        updateQuery.$unset = { [`solved.${questionId}`]: 1 };
    } else {
        updateQuery.$set = { [`solved.${questionId}`]: true };
    }

    // Safety: Safer $inc logic to prevent negative drops on rapid UI retries
    updateQuery.$inc = {
        "stats.totalSolved": isCurrentlySolved ? -1 : 1,
        [`stats.${diffKey}`]: isCurrentlySolved ? -1 : 1,
        [`activeDays.${today}`]: isCurrentlySolved
            ? (currentProgress?.activeDays?.[today] > 0 ? -1 : 0)
            : 1
    };

    const updatedProgress = await repository.updateSolvedProgress(userId, roadmapId, updateQuery);

    return {
            isSolved: !isCurrentlySolved,
            stats: updatedProgress.stats,
            activeDays: updatedProgress.activeDays
        };
};

// TOGGLE BOOKMARK / PIN
export const toggleBookmark = async (input) => {
    const { roadmapId } = input;
    const { questionId } = input;
    const userId = input.userId;

    if (!questionId || !roadmapId) throw new ApiError(400, "Missing parameters");

    const current = await repository.findBookmark(userId, roadmapId, questionId);
    const isBookmarked = current?.bookmarked?.[questionId];

    const updateQuery = isBookmarked
        ? { $unset: { [`bookmarked.${questionId}`]: 1 } }
        : { $set: { [`bookmarked.${questionId}`]: true } };

    await repository.updateBookmark(userId, roadmapId, updateQuery);

    return { isBookmarked: !isBookmarked };
};

// SAVE QUESTION NOTE
export const saveNote = async (input) => {
    const { roadmapId } = input;
    const { questionId, noteText } = input;
    const userId = input.userId;

    if (!questionId || !roadmapId) throw new ApiError(400, "Missing parameters");

    const updateQuery = (!noteText || noteText.trim() === "")
        ? { $unset: { [`notes.${questionId}`]: 1 } }
        : { $set: { [`notes.${questionId}`]: noteText } };

    await repository.updateNote(userId, roadmapId, updateQuery);

    return null;
};
