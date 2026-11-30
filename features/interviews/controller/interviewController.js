import * as service from "../service/interviewService.js";
import { asyncHandler } from "../../../utils/asyncHandler.js";
import { ApiError } from "../../../utils/ApiError.js";
import { ApiResponse } from "../../../utils/ApiResponse.js";

const statuses = { UNAUTHORIZED: 401, ROOM_REQUIRED: 400, NOT_FOUND: 404, FORBIDDEN: 403, COMPLETED: 400 };
async function execute(useCase) {
  try { return await useCase(); }
  catch (error) {
    if (error instanceof service.InterviewError) throw new ApiError(statuses[error.code], error.message);
    throw error;
  }
}
export const createInterviewSession = asyncHandler(async (req, res) => {
  const session = await execute(() => service.createInterviewSession({ userId: req.userId }));
  return res.status(201).json(new ApiResponse(201, session, "Interview session created successfully"));
});
export const getInterviewSession = asyncHandler(async (req, res) => {
  const session = await execute(() => service.getInterviewSession({ roomID: req.params.roomID, userId: req.userId }));
  return res.status(200).json(new ApiResponse(200, session, "Interview session fetched successfully"));
});
export const endInterviewSession = asyncHandler(async (req, res) => {
  const session = await execute(() => service.endInterviewSession({ roomID: req.params.roomID, userId: req.userId }));
  return res.status(200).json(new ApiResponse(200, session, "Interview completed and data archived successfully"));
});
