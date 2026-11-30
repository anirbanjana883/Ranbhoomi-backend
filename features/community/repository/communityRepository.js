import CommunityPost from '../model/communityPostModel.js';
import CommunityComment from '../model/communityCommentModel.js';
import CommunityVote from '../model/communityVoteModel.js';

export const createPost = (data) => CommunityPost.create(data);

export const findPostsForGravity = () => CommunityPost.find({ status: 'active', hotScore: { $gt: 0 } })
    .sort({ hotScore: -1 })
    .limit(500)
    .select('upvotes downvotes createdAt hotScore')
    .lean();

export const bulkUpdatePosts = (operations) => CommunityPost.bulkWrite(operations);

export const findNewestPosts = (query, limit) => CommunityPost.find(query)
            .sort({ createdAt: -1, _id: -1 })
            .limit(Number(limit) + 1)
            .populate('author', 'name username profilePicture')
            .lean();

export const findHotPosts = (query, skipAmt, limit) => CommunityPost.find(query)
            .sort({ hotScore: -1, _id: -1 })
            .skip(skipAmt)
            .limit(Number(limit))
            .populate('author', 'name username profilePicture')
            .lean();

export const findCommentById = (commentId) => CommunityComment.findById(commentId).lean();

export const incrementCommentCount = (postId) => CommunityPost.findByIdAndUpdate(
        postId,
        { $inc: { commentCount: 1 } },
        { new: true }
    );

export const createComment = (data) => CommunityComment.create(data);

export const findRootComments = (postId, skipAmt, limit) => CommunityComment.find({ postId, level: 1, isDeleted: false })
        .sort({ upvotes: -1, createdAt: -1 })
        .skip(skipAmt)
        .limit(Number(limit))
        .lean();

export const findCommentThreads = (postId, pathRegex) => CommunityComment.find({
        postId,
        path: { $regex: pathRegex }
    })
    .sort({ path: 1 })
    .populate('author', 'name username profilePicture')
    .lean();

export const findReplies = (parent, repliesRegex) => CommunityComment.find({
        _id: { $ne: parent._id }, // Don't fetch the parent again
        path: { $regex: repliesRegex }
    })
    .sort({ path: 1 })
    .populate('author', 'name username profilePicture')
    .lean();

export const findVote = (userId, entityId) => CommunityVote.findOne({ userId, entityId });

export const deleteVote = (voteId) => CommunityVote.findByIdAndDelete(voteId);

export const changeVoteType = async (vote, voteType) => {
    vote.voteType = voteType;
    return vote.save();
};

export const createVote = (userId, entityId, entityType, voteType) => CommunityVote.create({ userId, entityId, entityType, voteType });

export const updateVoteCounts = (entityType, entityId, updateQuery) => (entityType === 'CommunityPost' ? CommunityPost : CommunityComment).findByIdAndUpdate(entityId, updateQuery, { new: true })
        .select('upvotes downvotes createdAt');

export const updateHotScore = (entityId, newHotScore) => CommunityPost.findByIdAndUpdate(entityId, { hotScore: newHotScore }).exec();

export const softDeletePost = (postId, userId) => CommunityPost.findOneAndUpdate(
        { _id: postId, author: userId, status: { $ne: 'deleted' } },
        { $set: { status: 'deleted', content: '[This post was deleted by the author]' } },
        { new: true }
    );

export const softDeleteComment = (commentId, userId) => CommunityComment.findOneAndUpdate(
        { _id: commentId, author: userId, isDeleted: false },
        { $set: { isDeleted: true, content: '[deleted]' } },
        { new: true }
    );

export const searchPosts = (q, skipAmt, limit) => CommunityPost.find(
        { status: 'active', $text: { $search: q } },
        { score: { $meta: "textScore" } } // Project the relevance score
    )
    .sort({ score: { $meta: "textScore" } }) // Sort highest relevance first
    .skip(skipAmt)
    .limit(Number(limit))
    .populate('author', 'name username profilePicture')
    .lean();

export const countSearchPosts = (q) => CommunityPost.countDocuments({
        status: 'active',
        $text: { $search: q }
    });
