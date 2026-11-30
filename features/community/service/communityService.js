import * as repository from '../repository/communityRepository.js';
import { calculateHotScore } from '../../../utils/hotScore.js';

export const applyGravityToHotPosts = async () => {
    // Grab the top 500 active posts that actually have a score > 0
    const hotPosts = await repository.findPostsForGravity();

    if (hotPosts.length === 0) return;

    // Prepare BulkWrite operations for massive performance
    const bulkOps = hotPosts.map(post => {
        const newScore = calculateHotScore(post.upvotes, post.downvotes, post.createdAt);
        return {
            updateOne: {
                filter: { _id: post._id },
                update: { $set: { hotScore: newScore } }
            }
        };
    });

    if (bulkOps.length > 0) {
        await repository.bulkUpdatePosts(bulkOps);
    }
    
    console.log(`📉 Applied gravity decay to ${bulkOps.length} hot posts.`);
};
