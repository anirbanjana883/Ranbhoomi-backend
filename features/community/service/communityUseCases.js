import * as repository from '../repository/communityRepository.js';
import mongoose from 'mongoose';
import sanitizeHtml from 'sanitize-html';
import { ApiError } from '../../../utils/ApiError.js';
import { calculateHotScore } from '../../../utils/hotScore.js';

// Configuration for Markdown Sanitization
const sanitizeOptions = {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img', 'code', 'pre', 'span', 'h1', 'h2', 'h3']),
    allowedAttributes: {
        ...sanitizeHtml.defaults.allowedAttributes,
        img: ['src', 'alt'],
        span: ['class']
    }
};

// CREATE POST
export const createPost = async (input) => {
    let { title, content, tags } = input;
    const userId = input.userId;

    if (!title || !content) throw new ApiError(400, "Title and content are required.");

    // Safety: Prevent massive payloads crashing memory
    if (content.length > 50000) throw new ApiError(413, "Content exceeds 50,000 character limit.");

    // Security: Sanitize markdown to prevent <script> XSS injections
    const cleanContent = sanitizeHtml(content, sanitizeOptions);

    const post = await repository.createPost({
        author: userId,
        title: title.trim(),
        content: cleanContent,
        tags: Array.isArray(tags) ? tags.map(t => t.toLowerCase().trim()) : []
    });

    return post;
};

//  GET POSTS (CURSOR-BASED PAGINATION)
export const getPosts = async (input) => {
    const { cursor, page = 1, limit = 20, tag, sort = 'hot' } = input;

    const query = { status: 'active' };
    if (tag) query.tags = tag.toLowerCase();

    let posts;
    let nextCursor = null;
    let nextPage = null;

    if (sort === 'new') {
        // "New" Feed: Fast Cursor Pagination
        if (cursor) query._id = { $lt: cursor };

        posts = await repository.findNewestPosts(query, limit);

        const hasNext = posts.length > limit;
        if (hasNext) posts.pop();
        nextCursor = hasNext ? posts[posts.length - 1]._id : null;

    } else {
        // "Hot" Feed: Offset Pagination
        const skipAmt = (Number(page) - 1) * Number(limit);

        posts = await repository.findHotPosts(query, skipAmt, limit);

        // If we got a full page, assume there might be a next page
        nextPage = posts.length === Number(limit) ? Number(page) + 1 : null;
    }

    return { posts, nextCursor, nextPage };
};

// ADD COMMENT (MATERIALIZED PATH ENGINE)
export const addComment = async (input) => {
    const { postId, content, parentCommentId } = input;
    const userId = input.userId;

    if (!mongoose.Types.ObjectId.isValid(postId)) throw new ApiError(400, "Invalid Post ID.");
    if (!content) throw new ApiError(400, "Content is required.");
    if (content.length > 10000) throw new ApiError(413, "Comment exceeds 10,000 character limit.");

    const cleanContent = sanitizeHtml(content, sanitizeOptions);
    const commentId = new mongoose.Types.ObjectId();
    let path = `,${commentId},`;
    let level = 1;

    if (parentCommentId) {
        if (!mongoose.Types.ObjectId.isValid(parentCommentId)) throw new ApiError(400, "Invalid Parent Comment ID.");

        const parent = await repository.findCommentById(parentCommentId);
        if (!parent) throw new ApiError(404, "Parent comment not found.");
        if (parent.postId.toString() !== postId) throw new ApiError(400, "Post ID mismatch.");

        level = parent.level + 1;
        // Safety: Prevent infinite nesting breaking the UI
        if (level > 10) throw new ApiError(400, "Maximum reply depth of 10 reached.");

        path = `${parent.path}${commentId},`;
    }

    // Safety: Atomically increment AND check if post exists in one trip
    const post = await repository.incrementCommentCount(postId);
    if (!post) throw new ApiError(404, "Post not found or has been deleted.");

    const comment = await repository.createComment({
        _id: commentId, postId, author: userId, content: cleanContent,
        parentCommentId: parentCommentId || null, path, level
    });

    return comment;
};

// GET COMMENTS ( OPTIMIZED: 2-Step Root Pagination + Tree Build)
export const getComments = async (input) => {
    const { postId } = input;
    const { page = 1, limit = 20 } = input;

    if (!mongoose.Types.ObjectId.isValid(postId)) throw new ApiError(400, "Invalid Post ID.");

    const skipAmt = (Number(page) - 1) * Number(limit);

    //   ONLY the paginated top-level (root) comments
    const rootComments = await repository.findRootComments(postId, skipAmt, limit);

    if (rootComments.length === 0) {
        return { comments: [], hasThreads: false };
    }

    //  Extract their paths to fetch ONLY their subtrees
    const rootPaths = rootComments.map(c => c.path);

    const pathRegex = new RegExp(`^(${rootPaths.join('|')})`);

    const allCommentsInThreads = await repository.findCommentThreads(postId, pathRegex);

    //  O(N) In-Memory Tree Reconstruction
    const commentMap = {};
    const nestedComments = [];

    for (const comment of allCommentsInThreads) {
        if (comment.isDeleted) {
            comment.content = "[This comment was deleted]";
            comment.author = { name: "[Deleted]", username: "deleted" };
        }

        comment.children = [];
        commentMap[comment._id] = comment;

        if (comment.parentCommentId && commentMap[comment.parentCommentId]) {
            commentMap[comment.parentCommentId].children.push(comment);
        } else {
            nestedComments.push(comment);
        }
    }

    nestedComments.sort((a, b) => b.upvotes - a.upvotes || new Date(b.createdAt) - new Date(a.createdAt));

    return { comments: nestedComments, hasThreads: true };
};

// GET REPLIES (Reddit-style Lazy Loading for Deep Threads)
export const getReplies = async (input) => {
    const { commentId } = input;

    if (!mongoose.Types.ObjectId.isValid(commentId)) throw new ApiError(400, "Invalid Comment ID.");

    // 1. Get the parent comment to find its path
    const parent = await repository.findCommentById(commentId);
    if (!parent) throw new ApiError(404, "Comment not found.");

    // 2. Fetch everything that starts with the parent's path (excluding the parent itself)
    const repliesRegex = new RegExp(`^${parent.path}`);

    const replies = await repository.findReplies(parent, repliesRegex);

    // 3. Rebuild the subtree
    const commentMap = {};
    const rootReplies = [];

    for (const comment of replies) {
        if (comment.isDeleted) comment.content = "[This comment was deleted]";
        comment.children = [];
        commentMap[comment._id] = comment;

        // If the reply's direct parent is the comment we queried, it's a "root" of this subtree
        if (comment.parentCommentId.toString() === parent._id.toString()) {
            rootReplies.push(comment);
        } else if (commentMap[comment.parentCommentId]) {
            commentMap[comment.parentCommentId].children.push(comment);
        }
    }

    return rootReplies;
};

// TOGGLE VOTE
export const toggleVote = async (input) => {
    const { entityId, entityType, voteType } = input;
    const userId = input.userId;

    if (!mongoose.Types.ObjectId.isValid(entityId)) throw new ApiError(400, "Invalid Entity ID.");
    if (![1, -1].includes(voteType)) throw new ApiError(400, "Invalid vote type.");
    if (!['CommunityPost', 'CommunityComment'].includes(entityType)) throw new ApiError(400, "Invalid entity type.");


    const existingVote = await repository.findVote(userId, entityId);
    let updateQuery = {};

    if (existingVote) {
        if (existingVote.voteType === voteType) {
            await repository.deleteVote(existingVote._id);
            updateQuery = { $inc: voteType === 1 ? { upvotes: -1 } : { downvotes: -1 } };
        } else {
            await repository.changeVoteType(existingVote, voteType);
            updateQuery = { $inc: voteType === 1 ? { upvotes: 1, downvotes: -1 } : { upvotes: -1, downvotes: 1 } };
        }
    } else {
        await repository.createVote(userId, entityId, entityType, voteType);
        updateQuery = { $inc: voteType === 1 ? { upvotes: 1 } : { downvotes: 1 } };
    }

    const updatedEntity = await repository.updateVoteCounts(entityType, entityId, updateQuery);

    if (entityType === 'CommunityPost') {
        const newHotScore = calculateHotScore(
            updatedEntity.upvotes,
            updatedEntity.downvotes,
            updatedEntity.createdAt
        );
        // Fire and forget (no need to await this and slow down the user's click)
        repository.updateHotScore(entityId, newHotScore);
    }
    return updatedEntity;
};

// SOFT DELETE POST
export const deletePost = async (input) => {
    const { postId } = input;
    const userId = input.userId;

    if (!mongoose.Types.ObjectId.isValid(postId)) throw new ApiError(400, "Invalid Post ID.");

    const post = await repository.softDeletePost(postId, userId);

    if (!post) throw new ApiError(404, "Post not found or unauthorized.");

    return null;
};

// SOFT DELETE COMMENT
export const deleteComment = async (input) => {
    const { commentId } = input;
    const userId = input.userId;

    if (!mongoose.Types.ObjectId.isValid(commentId)) throw new ApiError(400, "Invalid Comment ID.");

    // Soft delete replaces content but keeps the path intact to preserve children
    const comment = await repository.softDeleteComment(commentId, userId);

    if (!comment) throw new ApiError(404, "Comment not found or unauthorized.");

    return null;
};


// SEARCH POSTS (Weighted Text Search)
export const searchPosts = async (input) => {
    const { q, page = 1, limit = 20 } = input;

    if (!q || q.trim() === '') {
        throw new ApiError(400, "Search query is required.");
    }

    const skipAmt = (Number(page) - 1) * Number(limit);

    // Fetch posts matching the text, project the textScore, and sort by it
    const posts = await repository.searchPosts(q, skipAmt, limit);

    // Optional: Count total results for frontend pagination controls
    const totalResults = await repository.countSearchPosts(q);

    const totalPages = Math.ceil(totalResults / Number(limit));

    return {
            posts,
            currentPage: Number(page),
            totalPages,
            hasNextPage: page < totalPages
        };
};
