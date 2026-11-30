import * as repository from "../repository/contestRepository.js";

export const publishEndedContestProblems = async () => {
  await repository.runRetryableTransaction(async (session) => {
    const now = new Date();

    const contestsToPublish = await repository.findEndedUnpublished(now, session);

    if (contestsToPublish.length === 0) return;

    console.log(`[Cron] Found ${contestsToPublish.length} contest(s) to publish.`);

    const problemIdsToPublish = [...new Set(
        contestsToPublish.flatMap(c => c.problems.map(p => p.problem))
    )];

    if (problemIdsToPublish.length > 0) {
      await repository.publishProblems(problemIdsToPublish, session);
    }

    const contestIds = contestsToPublish.map(c => c._id);
    await repository.markProblemsPublished(contestIds, session);
  });
};
