import * as service from '../service/roadmapAdminService.js';
import { ApiResponse } from '../../../utils/ApiResponse.js';
import { asyncHandler } from '../../../utils/asyncHandler.js';

export const createRoadmap = asyncHandler(async (req, res) => {
    const result = await service.createRoadmap({ roadmapId: req.body.roadmapId, title: req.body.title });
    return res.status(201).json(new ApiResponse(201, result, "New roadmap created successfully"));
});

export const addItem = asyncHandler(async (req, res) => {
    const result = await service.addItem({ roadmapId: req.params.roadmapId, type: req.body.type, title: req.body.title, parentId: req.body.parentId, link: req.body.link, difficulty: req.body.difficulty });
    return res.status(201).json(new ApiResponse(201, result, `${req.body.type} added successfully`));
});

export const updateItem = asyncHandler(async (req, res) => {
    const result = await service.updateItem({ roadmapId: req.params.roadmapId, itemId: req.params.itemId, type: req.body.type, title: req.body.title, link: req.body.link, difficulty: req.body.difficulty });
    return res.status(200).json(new ApiResponse(200, result, `${req.body.type} updated successfully`));
});

export const deleteItem = asyncHandler(async (req, res) => {
    const result = await service.deleteItem({ roadmapId: req.params.roadmapId, itemId: req.params.itemId, type: req.body.type, parentId: req.body.parentId });
    return res.status(200).json(new ApiResponse(200, result, `${req.body.type} and children deleted successfully`));
});
