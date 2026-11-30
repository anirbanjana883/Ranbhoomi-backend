import * as useCases from "../service/contestUseCases.js";
import { ApiResponse } from "../../../utils/ApiResponse.js";
import { asyncHandler } from "../../../utils/asyncHandler.js";

export const createContest = asyncHandler(async (req, res) => {
  const result = await useCases.createContest({ title: req.body.title, description: req.body.description, startTime: req.body.startTime, endTime: req.body.endTime, problemIds: req.body.problemIds, userId: req.userId });
  const status = 201;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const createPrivateContest = asyncHandler(async (req, res) => {
  const result = await useCases.createPrivateContest({ title: req.body.title, description: req.body.description, startTime: req.body.startTime, endTime: req.body.endTime, problemIds: req.body.problemIds, userId: req.userId });
  const status = 201;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const updatePrivateContest = asyncHandler(async (req, res) => {
  const result = await useCases.updatePrivateContest({ slug: req.params.slug, title: req.body.title, description: req.body.description, startTime: req.body.startTime, endTime: req.body.endTime, problemIds: req.body.problemIds, userId: req.userId });
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const getAllContests = asyncHandler(async (req, res) => {
  const result = await useCases.getAllContests();
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const getContestDetails = asyncHandler(async (req, res) => {
  const result = await useCases.getContestDetails({ slug: req.params.slug, userId: req.userId });
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const registerForContest = asyncHandler(async (req, res) => {
  const result = await useCases.registerForContest({ slug: req.params.slug, inviteCode: req.body.inviteCode, userId: req.userId });
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const deleteContest = asyncHandler(async (req, res) => {
  const result = await useCases.deleteContest({ slug: req.params.slug });
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const updateContest = asyncHandler(async (req, res) => {
  const result = await useCases.updateContest({ slug: req.params.slug, title: req.body.title, description: req.body.description, startTime: req.body.startTime, endTime: req.body.endTime, problemIds: req.body.problemIds });
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const calculateRanking = asyncHandler(async (req, res) => {
  const result = await useCases.calculateRanking({ slug: req.params.slug });
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});

export const getRanking = asyncHandler(async (req, res) => {
  const result = await useCases.getRanking({ slug: req.params.slug });
  const status = 200;
  return res.status(status).json(new ApiResponse(status, result.data, result.message));
});
