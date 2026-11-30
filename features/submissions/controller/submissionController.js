import * as submissionService from "../service/submissionService.js";
import { asyncHandler } from "../../../utils/asyncHandler.js";
import { ApiResponse } from "../../../utils/ApiResponse.js";

export const createSubmission = asyncHandler(async (req, res) => {
    const result = await submissionService.createSubmission(req.body, req.userId);
    return res.status(201).json(new ApiResponse(201, result, "Submission queued successfully"));
});

export const getSubmissionStatus = asyncHandler(async (req, res) => {
    const result = await submissionService.getSubmissionStatus(req.params.submissionId, req.userId);
    return res.status(200).json(new ApiResponse(200, result));
});

export const getSubmissionsForProblem = asyncHandler(async (req, res) => {
    const result = await submissionService.getSubmissionsForProblem(req.params.slug, req.userId);
    return res.status(200).json(new ApiResponse(200, result));
});
