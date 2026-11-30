import { v4 as uuidV4 } from "uuid";
import { interviewRepository as repository } from "../repository/interviewRepository.js";

export class InterviewError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export async function createInterviewSession({ userId }) {
  if (!userId) throw new InterviewError("UNAUTHORIZED", "Unauthorized request");
  return repository.create({ roomID: uuidV4(), interviewer: userId, candidate: null, status: "Scheduled", problem: null });
}
export async function getInterviewSession({ roomID, userId }) {
  if (!roomID) throw new InterviewError("ROOM_REQUIRED", "Room ID is required");
  let session = await repository.findPopulated(roomID);
  if (!session) throw new InterviewError("NOT_FOUND", "Interview session not found");
  let role = "observer";
  if (session.interviewer.toString() === userId.toString()) {
    role = "interviewer";
  } else if (session.candidate && session.candidate.toString() === userId.toString()) {
    role = "candidate";
  } else if (!session.candidate) {
    const updated = await repository.claimCandidate(roomID, {
      candidate: userId,
      status: session.status === "Scheduled" ? "Live" : session.status,
      startedAt: session.status === "Scheduled" ? new Date() : session.startedAt,
    });
    if (updated) { session = updated; role = "candidate"; }
  }
  let code = session.code;
  let language = session.language;
  try {
    const [cachedCode, cachedLanguage] = await repository.getCachedEditor(roomID);
    if (cachedCode) code = cachedCode;
    if (cachedLanguage) language = cachedLanguage;
  } catch (error) {
    console.error("Redis fetch failed, falling back to DB:", error);
  }
  return { ...session, role, code, language };
}
export async function endInterviewSession({ roomID, userId }) {
  if (!roomID) throw new InterviewError("ROOM_REQUIRED", "Room ID is required");
  const session = await repository.find(roomID);
  if (!session) throw new InterviewError("NOT_FOUND", "Interview session not found");
  if (session.interviewer.toString() !== userId.toString()) throw new InterviewError("FORBIDDEN", "Only the interviewer can end this session");
  if (session.status === "Completed") throw new InterviewError("COMPLETED", "Interview is already completed");
  const [finalCode, finalLanguage] = await repository.getCachedEditor(roomID);
  const updates = { status: "Completed", endedAt: new Date() };
  if (finalCode) updates.code = finalCode;
  if (finalLanguage) updates.language = finalLanguage;
  await repository.archive(session, updates);
  await repository.clearCachedEditor(roomID);
  return session;
}
