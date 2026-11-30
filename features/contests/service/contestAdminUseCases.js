import * as repository from "../repository/contestRepository.js";
import * as rankingService from "./rankingService.js"; 
import redisClient from "../../../config/redis.js"; 
import { ApiError } from "../../../utils/ApiError.js";

// ---  FINALIZE LEADERBOARDS (Cron Endpoint) ---
export const finalizeEndedContests = async () => {
  const now = new Date();

  const contestsToFinalize = await repository.findEndedUnfinalized(now); 

  if (contestsToFinalize.length === 0) {
    return { data: null, message: "No contests require finalization at this time." };
  }

  const finalizedContests = [];

  for (const contest of contestsToFinalize) {
    console.log(`[Cron] Finalizing Ranking for: ${contest.title}`);

    const finalRankings = await rankingService.calculateContestRanking(
      contest._id,
      contest.startTime
    );

    await repository.saveFinalRanking(contest._id, finalRankings);

    const cacheKey = `leaderboard:${contest.slug}`;
    const responseData = { contest: contest._id, rankings: finalRankings };
    await redisClient.set(cacheKey, JSON.stringify(responseData), "EX", 86400); 

    await redisClient.del(`live_leaderboard:${contest._id}`);
    await redisClient.del(`contest:${contest._id}:users`);
    await redisClient.del(`contest:${contest._id}:start`);

    await repository.markRankingsFinalized(contest._id);
    
    finalizedContests.push(contest.title);
  }

  return { data: { finalizedContests }, message: `Successfully finalized ${finalizedContests.length} contest(s).` };
};

// ---  PUBLISH PROBLEMS POST-CONTEST (Cron Endpoint) ---
export const publishEndedContestProblems = async () => {
  
  try {
    let publishedProblemsCount = 0;
    let publishedContestsCount = 0;

    await repository.runRetryableTransaction(async (session) => {
      const now = new Date();

      const contestsToPublish = await repository.findEndedUnpublished(now, session); 

      if (contestsToPublish.length === 0) return;

      const problemIdsToPublish = [...new Set(
        contestsToPublish.flatMap(c => c.problems.map(p => p.problem))
      )];

      if (problemIdsToPublish.length > 0) {
        await repository.publishProblems(problemIdsToPublish, session);
        publishedProblemsCount = problemIdsToPublish.length;
      }

      const contestIds = contestsToPublish.map(c => c._id);
      await repository.markProblemsPublished(contestIds, session);
      publishedContestsCount = contestIds.length;
    });

    if (publishedContestsCount === 0) {
      return { data: null, message: "No problems required publishing." };
    }

    return { data: { publishedProblemsCount, publishedContestsCount }, message: "Contest problems successfully published." };

  } catch (error) {
    throw new ApiError(500, "Transaction failed while publishing problems.", [], error.stack);
  }
};
