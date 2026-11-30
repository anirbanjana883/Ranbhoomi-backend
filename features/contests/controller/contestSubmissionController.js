import * as useCases from "../service/contestSubmissionUseCases.js";
import { ApiResponse } from "../../../utils/ApiResponse.js";
import { asyncHandler } from "../../../utils/asyncHandler.js";

export const createContestSubmission = asyncHandler(async (req, res) => {
  const result = await useCases.createContestSubmission({ slug: req.body.slug, problemSlug: req.body.problemSlug, language: req.body.language, code: req.body.code, userId: req.userId });
  const status = result.created ? 201 : 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const getContestSubmissionStatus = asyncHandler(async (req, res) => {
  const result = await useCases.getContestSubmissionStatus({ submissionId: req.params.submissionId, userId: req.userId });
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const getSubmissionsForProblem = asyncHandler(async (req, res) => {
  const result = await useCases.getSubmissionsForProblem({ slug: req.params.slug, userId: req.userId });
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});
