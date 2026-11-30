// Run: node --experimental-test-module-mocks --test tests/community-roadmap.test.js
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

// Intercept repositories before importing services/controllers: model files are
// never evaluated, so these tests also work while the model migration is pending.
// Unexpected persistence calls fail instead of silently returning undefined.
let stubs;
beforeEach(() => { stubs = {}; });
function mockRepository(feature, names) {
    mock.module(new URL(`../features/${feature}/repository/${feature}Repository.js`, import.meta.url).href, {
        namedExports: Object.fromEntries(names.map(name => [name, (...args) => {
            const key = `${feature}.${name}`;
            assert.ok(stubs[key], `Unexpected repository call: ${key}`);
            return stubs[key](...args);
        }]))
    });
}
mockRepository('community', [
    'createPost', 'findNewestPosts', 'findHotPosts', 'findCommentById',
    'incrementCommentCount', 'createComment', 'findRootComments', 'findCommentThreads',
    'findReplies', 'findVote', 'deleteVote', 'changeVoteType', 'createVote',
    'updateVoteCounts', 'updateHotScore', 'softDeletePost', 'softDeleteComment',
    'searchPosts', 'countSearchPosts'
]);
mockRepository('roadmap', [
    'listRoadmaps', 'findTemplate', 'findProgress', 'findQuestionActivity',
    'updateSolvedProgress', 'findBookmark', 'updateBookmark', 'updateNote',
    'templateExists', 'createTemplate', 'addItem', 'updateItem', 'findItemHierarchy', 'deleteItems'
]);

const community = await import('../features/community/service/communityUseCases.js');
const roadmap = await import('../features/roadmap/service/roadmapService.js');
const admin = await import('../features/roadmap/service/roadmapAdminService.js');
const communityHttp = await import('../features/community/controller/communityController.js');
const roadmapHttp = await import('../features/roadmap/controller/roadmapController.js');
const adminHttp = await import('../features/roadmap/controller/roadmapAdminController.js');
const entityId = '507f1f77bcf86cd799439011';
const userId = 'reader';
const progressInput = { userId, roadmapId: 'dsa', questionId: 'q1' };

function stub(t, key, implementation) {
    return (stubs[key] = t.mock.fn(implementation));
}
function apiError(statusCode, message) {
    return error => {
        assert.equal(error.statusCode, statusCode);
        assert.equal(error.message, message);
        assert.equal(error.success, false);
        return true;
    };
}
// Exercise the real asyncHandler and ApiResponse without Express or a socket.
function request(handler, input = {}) {
    return new Promise((resolve, reject) => {
        let status;
        handler({ params: {}, query: {}, body: {}, ...input }, {
            status(value) { status = value; return this; },
            json(body) { resolve({ status, body: JSON.parse(JSON.stringify(body)) }); }
        }, reject);
    });
}
function envelope(status, data, message) {
    return { status, body: { statusCode: status, data, message, success: status < 400 } };
}

test('roadmap authorization fails before persistence and forwards the original HTTP error', async () => {
    await assert.rejects(roadmap.getRoadmapData({ roadmapId: 'dsa' }), apiError(401, 'Unauthorized access.'));
    await assert.rejects(request(roadmapHttp.getRoadmapData, { params: { roadmapId: 'dsa' } }), apiError(401, 'Unauthorized access.'));
});

test('community deletion scopes ownership and preserves unauthorized/not-found errors', async t => {
    const removePost = stub(t, 'community.softDeletePost', async () => null);
    const removeComment = stub(t, 'community.softDeleteComment', async () => null);
    await assert.rejects(community.deletePost({ postId: entityId, userId }), apiError(404, 'Post not found or unauthorized.'));
    await assert.rejects(community.deleteComment({ commentId: entityId, userId }), apiError(404, 'Comment not found or unauthorized.'));
    assert.deepEqual(removePost.mock.calls[0].arguments, [entityId, userId]);
    assert.deepEqual(removeComment.mock.calls[0].arguments, [entityId, userId]);
});

test('vote validation rejects bad IDs, vote values and entity types before persistence', async () => {
    const valid = { entityId, userId, entityType: 'CommunityPost', voteType: 1 };
    for (const [patch, message] of [
        [{ entityId: 'bad' }, 'Invalid Entity ID.'],
        [{ voteType: 0 }, 'Invalid vote type.'],
        [{ voteType: '1' }, 'Invalid vote type.'],
        [{ entityType: 'User' }, 'Invalid entity type.']
    ]) {
        await assert.rejects(community.toggleVote({ ...valid, ...patch }), apiError(400, message));
    }
});

for (const voteType of [1, -1]) {
    for (const mode of ['new', 'remove', 'switch']) {
        test(`${mode} ${voteType} vote preserves count transitions`, async t => {
            const existing = mode === 'new' ? null : { _id: 'vote', voteType: mode === 'remove' ? voteType : -voteType };
            const lookup = stub(t, 'community.findVote', async () => existing);
            const mutationName = mode === 'new' ? 'createVote' : mode === 'remove' ? 'deleteVote' : 'changeVoteType';
            const mutation = stub(t, `community.${mutationName}`, async () => {});
            const updated = { upvotes: 3, downvotes: 2 };
            const update = stub(t, 'community.updateVoteCounts', async () => updated);
            assert.equal(await community.toggleVote({ userId, entityId, entityType: 'CommunityComment', voteType }), updated);
            assert.deepEqual(lookup.mock.calls[0].arguments, [userId, entityId]);
            const increments = mode === 'switch'
                ? { upvotes: voteType, downvotes: -voteType }
                : { [voteType === 1 ? 'upvotes' : 'downvotes']: mode === 'remove' ? -1 : 1 };
            assert.deepEqual(update.mock.calls[0].arguments, ['CommunityComment', entityId, { $inc: increments }]);
            assert.deepEqual(mutation.mock.calls[0].arguments, mode === 'new'
                ? [userId, entityId, 'CommunityComment', voteType]
                : mode === 'remove' ? ['vote'] : [existing, voteType]);
            assert.equal(mutation.mock.callCount(), 1);
        });
    }
}

test('post vote refreshes hot score and preserves the HTTP response', async t => {
    stub(t, 'community.findVote', async () => null);
    stub(t, 'community.createVote', async () => {});
    const updated = { upvotes: 1, downvotes: 0, createdAt: '2026-01-01T00:00:00.000Z' };
    stub(t, 'community.updateVoteCounts', async () => updated);
    const refresh = stub(t, 'community.updateHotScore', () => Promise.resolve());
    assert.deepEqual(await request(communityHttp.toggleVote, {
        userId, body: { entityId, entityType: 'CommunityPost', voteType: 1 }
    }), envelope(200, updated, 'Vote registered successfully'));
    assert.equal(refresh.mock.callCount(), 1);
    assert.equal(refresh.mock.calls[0].arguments[0], entityId);
    assert.ok(Number.isFinite(refresh.mock.calls[0].arguments[1]));
});

test('post creation sanitizes content and normalizes title/tags with HTTP 201', async t => {
    const create = stub(t, 'community.createPost', async data => ({ _id: entityId, ...data }));
    const data = { _id: entityId, author: userId, title: 'Hello', content: '<p>Safe</p>', tags: ['dsa'] };
    assert.deepEqual(await request(communityHttp.createPost, {
        userId, body: { title: ' Hello ', content: '<p>Safe</p><script>alert(1)</script>', tags: [' DSA '] }
    }), envelope(201, data, 'Post created successfully'));
    assert.equal(create.mock.callCount(), 1);
});

test('empty comment page preserves its distinct HTTP message and array payload', async t => {
    stub(t, 'community.findRootComments', async () => []);
    assert.deepEqual(await request(communityHttp.getComments, { params: { postId: entityId } }),
        envelope(200, [], 'No comments found.'));
});

test('comment trees preserve descendants while masking deleted authors/content', async t => {
    const root = { _id: 'root', path: ',root,', upvotes: 1, createdAt: '2026-01-01' };
    const child = { _id: 'child', parentCommentId: 'root', isDeleted: true, content: 'private', author: { name: 'Original' } };
    stub(t, 'community.findRootComments', async () => [root]);
    stub(t, 'community.findCommentThreads', async () => [root, child]);
    const response = await request(communityHttp.getComments, { params: { postId: entityId } });
    assert.deepEqual(response, envelope(200, [{ ...root, children: [{ ...child,
        content: '[This comment was deleted]', author: { name: '[Deleted]', username: 'deleted' }, children: []
    }] }], 'Comment tree rebuilt successfully'));
});

test('roadmap response supplies defaults for new users and preserves existing progress', async t => {
    const template = { roadmapId: 'dsa' };
    stub(t, 'roadmap.findTemplate', async () => template);
    const find = stub(t, 'roadmap.findProgress', async () => null);
    const defaults = { solved: {}, bookmarked: {}, notes: {}, stats: { totalSolved: 0, easy: 0, medium: 0, hard: 0 }, activeDays: {} };
    assert.deepEqual(await request(roadmapHttp.getRoadmapData, { userId, params: { roadmapId: 'dsa' } }),
        envelope(200, { template, progress: defaults }, 'Roadmap data fetched'));
    assert.deepEqual(find.mock.calls[0].arguments, [userId, 'dsa']);
    const saved = { solved: { q1: true }, notes: { q1: 'note' } };
    stub(t, 'roadmap.findProgress', async () => saved);
    assert.equal((await roadmap.getRoadmapData(progressInput)).progress, saved);
    stub(t, 'roadmap.findTemplate', async () => null);
    await assert.rejects(roadmap.getRoadmapData(progressInput), apiError(404, 'Roadmap template not found.'));
});

for (const scenario of [
    { solved: false, activity: 0, difficulty: 'Easy', key: 'easy', delta: 1, activityDelta: 1 },
    { solved: false, activity: 0, difficulty: 'unknown', key: 'medium', delta: 1, activityDelta: 1 },
    { solved: true, activity: 2, difficulty: 'Hard', key: 'hard', delta: -1, activityDelta: -1 },
    { solved: true, activity: 0, difficulty: 'Basic', key: 'basic', delta: -1, activityDelta: 0 }
]) {
    test(`solved=${scenario.solved}, activity=${scenario.activity}, difficulty=${scenario.difficulty}`, async t => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-04T12:00:00Z') });
        const today = '2026-03-04';
        const find = stub(t, 'roadmap.findQuestionActivity', async () => scenario.solved
            ? { solved: { q1: true }, activeDays: { [today]: scenario.activity } } : null);
        const persisted = { stats: { totalSolved: 10 }, activeDays: { [today]: 3 } };
        const update = stub(t, 'roadmap.updateSolvedProgress', async () => persisted);
        assert.deepEqual(await request(roadmapHttp.toggleSolvedStatus, {
            userId, params: { roadmapId: 'dsa' }, body: { questionId: 'q1', difficulty: scenario.difficulty }
        }), envelope(200, { isSolved: !scenario.solved, ...persisted }, 'Question status updated'));
        assert.deepEqual(find.mock.calls[0].arguments, [userId, 'dsa', 'q1', today]);
        assert.deepEqual(update.mock.calls[0].arguments, [userId, 'dsa', {
            [scenario.solved ? '$unset' : '$set']: { 'solved.q1': scenario.solved ? 1 : true },
            $inc: { 'stats.totalSolved': scenario.delta, [`stats.${scenario.key}`]: scenario.delta, [`activeDays.${today}`]: scenario.activityDelta }
        }]);
    });
}

test('bookmark toggles both directions; notes preserve text or clear blank input', async t => {
    for (const bookmarked of [false, true]) {
        stub(t, 'roadmap.findBookmark', async () => bookmarked ? { bookmarked: { q1: true } } : null);
        const update = stub(t, 'roadmap.updateBookmark', async () => {});
        assert.deepEqual(await roadmap.toggleBookmark(progressInput), { isBookmarked: !bookmarked });
        assert.deepEqual(update.mock.calls[0].arguments, [userId, 'dsa', bookmarked
            ? { $unset: { 'bookmarked.q1': 1 } } : { $set: { 'bookmarked.q1': true } }]);
    }
    for (const noteText of [' keep spaces ', '   ', undefined]) {
        const update = stub(t, 'roadmap.updateNote', async () => {});
        assert.deepEqual(await request(roadmapHttp.saveNote, {
            userId, params: { roadmapId: 'dsa' }, body: { questionId: 'q1', noteText }
        }), envelope(200, null, 'Note saved successfully'));
        assert.deepEqual(update.mock.calls[0].arguments, [userId, 'dsa', noteText?.trim()
            ? { $set: { 'notes.q1': noteText } } : { $unset: { 'notes.q1': 1 } }]);
    }
});

test('progress mutations reject missing IDs before persistence', async () => {
    await assert.rejects(roadmap.toggleSolvedStatus({ userId }), apiError(400, 'Roadmap ID and Question ID are required'));
    for (const action of [roadmap.toggleBookmark, roadmap.saveNote]) {
        await assert.rejects(action({ userId }), apiError(400, 'Missing parameters'));
    }
});

test('admin duplicate roadmap validation and creation HTTP contract remain intact', async t => {
    stub(t, 'roadmap.templateExists', async () => true);
    await assert.rejects(admin.createRoadmap({ roadmapId: 'dsa', title: 'DSA' }), apiError(409, 'A roadmap with this ID already exists.'));
    stub(t, 'roadmap.templateExists', async () => false);
    const create = stub(t, 'roadmap.createTemplate', async data => data);
    assert.deepEqual(await request(adminHttp.createRoadmap, { body: { roadmapId: 'dsa', title: ' DSA ' } }),
        envelope(201, { id: 'dsa' }, 'New roadmap created successfully'));
    assert.equal(create.mock.calls[0].arguments[0].title, 'DSA');
});

test('topic deletion cascades through subtopics/questions and keeps HTTP null payload', async t => {
    stub(t, 'roadmap.findItemHierarchy', async () => ({
        topics: { t1: { subTopicOrder: ['s1', 's2'] } },
        subTopics: { s1: { questionOrder: ['q1', 'q2'] }, s2: { questionOrder: ['q3'] } }
    }));
    const remove = stub(t, 'roadmap.deleteItems', async () => {});
    assert.deepEqual(await request(adminHttp.deleteItem, {
        params: { roadmapId: 'dsa', itemId: 't1' }, body: { type: 'topic' }
    }), envelope(200, null, 'topic and children deleted successfully'));
    assert.deepEqual(remove.mock.calls[0].arguments, ['dsa', {
        'topics.t1': 1, 'subTopics.s1': 1, 'questions.q1': 1, 'questions.q2': 1,
        'subTopics.s2': 1, 'questions.q3': 1
    }, { 'sheet.topicOrder': 't1' }]);
});
