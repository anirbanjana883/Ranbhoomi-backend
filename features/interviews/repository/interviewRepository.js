import InterviewSession from "../model/interviewSessionModel.js";
import redisClient from "../../../config/redis.js";

export const interviewRepository = {
  create: (data) => InterviewSession.create(data),
  find: (roomID) => InterviewSession.findOne({ roomID }),
  findPopulated: (roomID) => InterviewSession.findOne({ roomID }).populate("problem").lean(),
  claimCandidate: (roomID, updates) => InterviewSession.findOneAndUpdate(
    { roomID, candidate: null }, updates, { new: true, lean: true },
  ).populate("problem"),
  getCachedEditor: (roomID) => Promise.all([
    redisClient.get(`interview:session:${roomID}:code`),
    redisClient.get(`interview:session:${roomID}:language`),
  ]),
  async archive(session, updates) {
    Object.assign(session, updates);
    await session.save();
  },
  clearCachedEditor: (roomID) => Promise.all([
    redisClient.del(`interview:session:${roomID}:code`),
    redisClient.del(`interview:session:${roomID}:language`),
  ]),
};
