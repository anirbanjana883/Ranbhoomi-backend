import * as service from '../service/roadmapService.js';
import { ApiResponse } from '../../../utils/ApiResponse.js';
import { asyncHandler } from '../../../utils/asyncHandler.js';

export const getAllRoadmaps = asyncHandler(async (req, res) => {
    const result = await service.getAllRoadmaps();
    return res.status(200).json(new ApiResponse(200, result, "Roadmap list fetched successfully"));
});

export const getRoadmapData = asyncHandler(async (req, res) => {
    const result = await service.getRoadmapData({ roadmapId: req.params.roadmapId, userId: req.userId });
    return res.status(200).json(new ApiResponse(200, result, "Roadmap data fetched"));
});

export const toggleSolvedStatus = asyncHandler(async (req, res) => {
    const result = await service.toggleSolvedStatus({ roadmapId: req.params.roadmapId, questionId: req.body.questionId, difficulty: req.body.difficulty, userId: req.userId });
    return res.status(200).json(new ApiResponse(200, result, "Question status updated"));
});

export const toggleBookmark = asyncHandler(async (req, res) => {
    const result = await service.toggleBookmark({ roadmapId: req.params.roadmapId, questionId: req.body.questionId, userId: req.userId });
    return res.status(200).json(new ApiResponse(200, result, "Bookmark toggled"));
});

export const saveNote = asyncHandler(async (req, res) => {
    const result = await service.saveNote({ roadmapId: req.params.roadmapId, questionId: req.body.questionId, noteText: req.body.noteText, userId: req.userId });
    return res.status(200).json(new ApiResponse(200, result, "Note saved successfully"));
});
