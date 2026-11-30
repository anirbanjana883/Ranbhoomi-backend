import * as problemService from "../service/problemService.js";
import { asyncHandler } from "../../../utils/asyncHandler.js";
import { ApiResponse } from "../../../utils/ApiResponse.js";

export const getAllProblems = asyncHandler(async (req, res) => {
    const result = await problemService.getAllProblems(req.query);
    return res.status(200).json(new ApiResponse(200, result));
});

export const getAllProblemsAdmin = asyncHandler(async (req, res) => {
    const result = await problemService.getAllProblemsAdmin(req.query);
    return res.status(200).json(new ApiResponse(200, result));
});

export const getProblemBySlug = asyncHandler(async (req, res) => {
    const result = await problemService.getProblemBySlug(req.params.slug);
    return res.status(200).json(new ApiResponse(200, result));
});

export const getProblemForEdit = asyncHandler(async (req, res) => {
    const result = await problemService.getProblemForEdit(req.params.slug);
    return res.status(200).json(new ApiResponse(200, result));
});

export const createProblem = asyncHandler(async (req, res) => {
    const result = await problemService.createProblem(req.body);
    return res.status(201).json(new ApiResponse(201, result, "Problem Created Successfully"));
});

export const updateProblem = asyncHandler(async (req, res) => {
    const result = await problemService.updateProblem(req.params.slug, req.body);
    return res.status(200).json(new ApiResponse(200, result, "Problem updated successfully"));
});

export const deleteProblem = asyncHandler(async (req, res) => {
    const result = await problemService.deleteProblem(req.params.slug);
    return res.status(200).json(new ApiResponse(200, result, "Problem soft-deleted successfully"));
});

export const getAllTestCasesForProblem = asyncHandler(async (req, res) => {
    const result = await problemService.getAllTestCasesForProblem(req.params.slug);
    return res.status(200).json(new ApiResponse(200, result));
});

export const addTestCaseToProblem = asyncHandler(async (req, res) => {
    const result = await problemService.addTestCaseToProblem(req.params.slug, req.body);
    return res.status(201).json(new ApiResponse(201, result));
});

export const deleteTestCaseFromProblem = asyncHandler(async (req, res) => {
    const result = await problemService.deleteTestCaseFromProblem(req.params.testCaseId);
    return res.status(200).json(new ApiResponse(200, result, "Test case deleted successfully."));
});

export const getProblemSolution = asyncHandler(async (req, res) => {
    const result = await problemService.getProblemSolution(req.params.slug, req.userId, req.userRole);
    return res.status(200).json(new ApiResponse(200, result));
});

export const getUnpublishedProblems = asyncHandler(async (req, res) => {
    const result = await problemService.getUnpublishedProblems();
    return res.status(200).json(new ApiResponse(200, result, "Available contest problems fetched."));
});
