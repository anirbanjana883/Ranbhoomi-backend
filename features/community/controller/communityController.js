import * as service from '../service/communityUseCases.js';
import { ApiResponse } from '../../../utils/ApiResponse.js';
import { asyncHandler } from '../../../utils/asyncHandler.js';

export const createPost = asyncHandler(async (req, res) => {
    const result = await service.createPost({ title: req.body.title, content: req.body.content, tags: req.body.tags, userId: req.userId });
    return res.status(201).json(new ApiResponse(201, result, "Post created successfully"));
});

export const getPosts = asyncHandler(async (req, res) => {
    const result = await service.getPosts({ cursor: req.query.cursor, page: req.query.page, limit: req.query.limit, tag: req.query.tag, sort: req.query.sort });
    return res.status(200).json(new ApiResponse(200, result, "Posts fetched successfully"));
});

export const addComment = asyncHandler(async (req, res) => {
    const result = await service.addComment({ postId: req.body.postId, content: req.body.content, parentCommentId: req.body.parentCommentId, userId: req.userId });
    return res.status(201).json(new ApiResponse(201, result, "Comment added successfully"));
});

export const getComments = asyncHandler(async (req, res) => {
    const result = await service.getComments({ postId: req.params.postId, page: req.query.page, limit: req.query.limit });
    return res.status(200).json(new ApiResponse(200, result.comments, result.hasThreads ? "Comment tree rebuilt successfully" : "No comments found."));
});

export const getReplies = asyncHandler(async (req, res) => {
    const result = await service.getReplies({ commentId: req.params.commentId });
    return res.status(200).json(new ApiResponse(200, result, "Subtree replies fetched successfully"));
});

export const toggleVote = asyncHandler(async (req, res) => {
    const result = await service.toggleVote({ entityId: req.body.entityId, entityType: req.body.entityType, voteType: req.body.voteType, userId: req.userId });
    return res.status(200).json(new ApiResponse(200, result, "Vote registered successfully"));
});

export const deletePost = asyncHandler(async (req, res) => {
    const result = await service.deletePost({ postId: req.params.postId, userId: req.userId });
    return res.status(200).json(new ApiResponse(200, result, "Post deleted successfully"));
});

export const deleteComment = asyncHandler(async (req, res) => {
    const result = await service.deleteComment({ commentId: req.params.commentId, userId: req.userId });
    return res.status(200).json(new ApiResponse(200, result, "Comment deleted successfully"));
});

export const searchPosts = asyncHandler(async (req, res) => {
    const result = await service.searchPosts({ q: req.query.q, page: req.query.page, limit: req.query.limit });
    return res.status(200).json(new ApiResponse(200, result, "Search results fetched successfully"));
});
