import * as useCases from "../service/contestAdminUseCases.js";
import { ApiResponse } from "../../../utils/ApiResponse.js";
import { asyncHandler } from "../../../utils/asyncHandler.js";

export const finalizeEndedContests = asyncHandler(async (req, res) => {
  const result = await useCases.finalizeEndedContests();
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const publishEndedContestProblems = asyncHandler(async (req, res) => {
  const result = await useCases.publishEndedContestProblems();
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});
