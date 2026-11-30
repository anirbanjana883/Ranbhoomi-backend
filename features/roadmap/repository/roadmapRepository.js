import RoadmapTemplate from '../model/roadmapTemplateModel.js';
import UserProgress from '../model/userProgressModel.js';

export const listRoadmaps = () => RoadmapTemplate.find({})
        .select('roadmapId title category description -_id')
        .lean();

export const findTemplate = (roadmapId) => RoadmapTemplate.findOne({ roadmapId }).lean();

export const findProgress = (userId, roadmapId) => UserProgress.findOne({ userId, roadmapId })
            .select("solved bookmarked notes stats activeDays") // Stripped unnecessary data
            .lean();

export const findQuestionActivity = (userId, roadmapId, questionId, today) => UserProgress.findOne(
        { userId, roadmapId },
        { [`solved.${questionId}`]: 1, [`activeDays.${today}`]: 1 }
    ).lean();

export const updateSolvedProgress = (userId, roadmapId, updateQuery) => UserProgress.findOneAndUpdate(
        { userId, roadmapId },
        updateQuery,
        { new: true, upsert: true, setDefaultsOnInsert: true }
    );

export const findBookmark = (userId, roadmapId, questionId) => UserProgress.findOne({ userId, roadmapId }, { [`bookmarked.${questionId}`]: 1 }).lean();

export const updateBookmark = (userId, roadmapId, updateQuery) => UserProgress.findOneAndUpdate(
        { userId, roadmapId },
        updateQuery,
        { upsert: true }
    );

export const updateNote = (userId, roadmapId, updateQuery) => UserProgress.findOneAndUpdate(
        { userId, roadmapId },
        updateQuery,
        { upsert: true }
    );

export const templateExists = (roadmapId) => RoadmapTemplate.exists({ roadmapId });

export const createTemplate = (data) => RoadmapTemplate.create(data);

export const addItem = (filterQuery, updateQuery) => RoadmapTemplate.findOneAndUpdate(filterQuery, updateQuery, { new: true });

export const updateItem = (filterQuery, updateQuery) => RoadmapTemplate.findOneAndUpdate(filterQuery, updateQuery);

export const findItemHierarchy = (roadmapId) => RoadmapTemplate.findOne({ roadmapId })
        .select('sheet topics subTopics')
        .lean();

export const deleteItems = (roadmapId, unsetQuery, pullQuery) => RoadmapTemplate.updateOne(
        { roadmapId },
        { $unset: unsetQuery, $pull: pullQuery }
    );
