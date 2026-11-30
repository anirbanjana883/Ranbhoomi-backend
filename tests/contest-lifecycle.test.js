// Run: node --experimental-test-module-mocks --test tests/contest-lifecycle.test.js
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

let handlers;
let calls;
const invoke = (name, args) => {
    calls.push([name, ...args]);
    assert.ok(handlers[name], `Unexpected boundary call: ${name}`);
    return handlers[name](...args);
};
const repositoryNames = [
    'runRetryableTransaction', 'findEndedUnpublished', 'publishProblems',
    'markProblemsPublished', 'findEndedUnfinalized', 'saveFinalRanking',
    'markRankingsFinalized', 'findSubmissionsForRanking', 'populateRankingUsers',
    'findContestStartTime', 'findLeaderboardUsers',
];
mock.module(new URL('../features/contests/repository/contestRepository.js', import.meta.url).href, {
    namedExports: Object.fromEntries(repositoryNames.map(name => [name, (...args) => invoke(name, args)])),
});
mock.module(new URL('../config/redis.js', import.meta.url).href, {
    defaultExport: Object.fromEntries(['set', 'del', 'get', 'hget', 'hset', 'zadd', 'publish', 'zrange', 'hmget']
        .map(name => [name, (...args) => invoke(`cache.${name}`, args)])),
});

// The lifecycle AND ranking services are real; no models, database, or Redis
// connection are evaluated. Missing stubs fail, including unexpected cache work.
const publisher = await import('../features/contests/service/contestPublisher.js');
const finalizer = await import('../features/contests/service/contestFinalizer.js');
const admin = await import('../features/contests/service/contestAdminUseCases.js');
const now = new Date('2026-11-30T12:00:00Z');
const startTime = new Date('2026-11-30T10:00:00Z');
const contest = { _id: 'contest-1', slug: 'weekly', title: 'Weekly', startTime };
const session = Object.freeze({ transaction: 'publication' });
const names = () => calls.map(([name]) => name);
const argsFor = name => calls.filter(([key]) => key === name).map(([, ...args]) => args);
const deferred = () => {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
};

beforeEach(t => {
    handlers = {};
    calls = [];
    t.mock.timers.enable({ apis: ['Date'], now });
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
});

function publicationSetup(contests) {
    handlers.runRetryableTransaction = async work => {
        calls.push(['transaction.begin']);
        try {
            await work(session);
            calls.push(['transaction.commit']);
        } catch (error) {
            calls.push(['transaction.abort']);
            throw error;
        }
    };
    handlers.findEndedUnpublished = async (cutoff, receivedSession) => {
        assert.deepEqual(cutoff, now);
        assert.equal(receivedSession, session);
        return contests;
    };
    handlers.publishProblems = async (ids, receivedSession) => assert.equal(receivedSession, session);
    handlers.markProblemsPublished = async (ids, receivedSession) => assert.equal(receivedSession, session);
}

for (const [label, service] of [['scheduled', publisher], ['admin', admin]]) {
    test(`${label} publication shares one transaction, deduplicates problems, and awaits writes and commit`, async () => {
        publicationSetup([
            { _id: 'c1', problems: [{ problem: 'p1' }, { problem: 'p2' }] },
            { _id: 'c2', problems: [{ problem: 'p1' }] },
        ]);
        const writeStarted = deferred();
        const write = deferred();
        const commitStarted = deferred();
        const commit = deferred();
        const run = handlers.runRetryableTransaction;
        handlers.runRetryableTransaction = async work => {
            await run(work);
            commitStarted.resolve();
            await commit.promise;
        };
        handlers.publishProblems = async (ids, receivedSession) => {
            assert.equal(receivedSession, session);
            writeStarted.resolve();
            await write.promise;
        };
        let settled = false;
        const pending = service.publishEndedContestProblems().then(result => { settled = true; return result; });
        await writeStarted.promise;
        assert.equal(settled, false);
        assert.equal(argsFor('markProblemsPublished').length, 0, 'must await problem publication before marking contests');
        write.resolve();
        await commitStarted.promise;
        assert.equal(settled, false, 'must await the repository transaction before reporting success');
        commit.resolve();
        const result = await pending;
        assert.deepEqual(argsFor('publishProblems'), [[['p1', 'p2'], session]]);
        assert.deepEqual(argsFor('markProblemsPublished'), [[['c1', 'c2'], session]]);
        assert.deepEqual(names(), ['runRetryableTransaction', 'transaction.begin', 'findEndedUnpublished',
            'publishProblems', 'markProblemsPublished', 'transaction.commit']);
        assert.deepEqual(result, label === 'admin' ? {
            data: { publishedProblemsCount: 2, publishedContestsCount: 2 },
            message: 'Contest problems successfully published.',
        } : undefined);
    });

    test(`${label} publication with no ended contests performs no writes`, async () => {
        publicationSetup([]);
        const result = await service.publishEndedContestProblems();
        assert.deepEqual(names(), ['runRetryableTransaction', 'transaction.begin', 'findEndedUnpublished', 'transaction.commit']);
        assert.deepEqual(result, label === 'admin'
            ? { data: null, message: 'No problems required publishing.' } : undefined);
    });

    test(`${label} publication with no problems still marks the contest within its transaction`, async () => {
        publicationSetup([{ _id: 'empty', problems: [] }]);
        await service.publishEndedContestProblems();
        assert.deepEqual(argsFor('publishProblems'), []);
        assert.deepEqual(argsFor('markProblemsPublished'), [[['empty'], session]]);
    });

    for (const failureAt of ['findEndedUnpublished', 'publishProblems', 'markProblemsPublished', 'commit']) {
        test(`${label} publication preserves failure semantics at ${failureAt}`, async () => {
            publicationSetup([{ _id: 'c1', problems: [{ problem: 'p1' }] }]);
            const failure = new Error(`Failure at ${failureAt}`);
            if (failureAt === 'commit') {
                handlers.runRetryableTransaction = async work => { await work(session); throw failure; };
            } else {
                handlers[failureAt] = async () => { throw failure; };
            }
            await assert.rejects(service.publishEndedContestProblems(), error => {
                if (label === 'scheduled') assert.equal(error, failure);
                else {
                    assert.equal(error.statusCode, 500);
                    assert.equal(error.message, 'Transaction failed while publishing problems.');
                    assert.equal(error.stack, failure.stack);
                }
                return true;
            });
            assert.ok(!names().includes('transaction.commit'));
            if (failureAt === 'findEndedUnpublished' || failureAt === 'publishProblems') {
                assert.equal(argsFor('markProblemsPublished').length, 0);
            }
            assert.ok(!names().some(name => name.startsWith('cache.')));
        });
    }
}

function finalizationSetup(contests = [contest]) {
    handlers.findEndedUnfinalized = async cutoff => { assert.deepEqual(cutoff, now); return contests; };
    handlers.findSubmissionsForRanking = async id => {
        assert.equal(id, contest._id);
        return [{ user: 'u1', problem: 'p1', status: 'Accepted', score: 50,
            createdAt: new Date('2026-11-30T10:05:00Z') }];
    };
    handlers.populateRankingUsers = async rankings => {
        rankings[0].user = { _id: 'u1', username: 'winner' };
    };
    handlers.saveFinalRanking = async () => {};
    handlers['cache.set'] = async () => {};
    handlers['cache.del'] = async () => {};
    handlers.markRankingsFinalized = async () => {};
}
const expectedRankings = [{ user: { _id: 'u1', username: 'winner' }, totalScore: 50, totalPenalty: 5,
    problemResults: [{ problem: 'p1', status: 'Accepted', penalty: 5, submissionTime: 5 }], rank: 1 }];

for (const [label, service] of [['scheduled', finalizer], ['admin', admin]]) {
    test(`${label} finalization awaits durable rankings before caching and cache cleanup before finalized flag`, async () => {
        finalizationSetup();
        const saveStarted = deferred();
        const save = deferred();
        const cacheStarted = deferred();
        const cacheWrite = deferred();
        const cleanupStarted = deferred();
        const cleanup = deferred();
        handlers.saveFinalRanking = async () => { saveStarted.resolve(); await save.promise; };
        handlers['cache.set'] = async () => { cacheStarted.resolve(); await cacheWrite.promise; };
        handlers['cache.del'] = async () => { cleanupStarted.resolve(); await cleanup.promise; };
        const pending = service.finalizeEndedContests();
        await saveStarted.promise;
        assert.equal(argsFor('cache.set').length, 0);
        save.resolve();
        await cacheStarted.promise;
        assert.equal(argsFor('cache.del').length, 0);
        assert.equal(argsFor('markRankingsFinalized').length, 0);
        cacheWrite.resolve();
        await cleanupStarted.promise;
        assert.equal(argsFor('markRankingsFinalized').length, 0, 'must await cache cleanup before marking finalized');
        cleanup.resolve();
        const result = await pending;
        assert.deepEqual(argsFor('saveFinalRanking'), [[contest._id, expectedRankings]]);
        assert.deepEqual(argsFor('cache.set'), [[`leaderboard:${contest.slug}`,
            JSON.stringify({ contest: contest._id, rankings: expectedRankings }),
            ...(label === 'scheduled' ? [{ ex: 86400 }] : ['EX', 86400])]]);
        const cleanupKeys = [`live_leaderboard:${contest._id}`];
        if (label === 'admin') cleanupKeys.push(`contest:${contest._id}:users`, `contest:${contest._id}:start`);
        assert.deepEqual(argsFor('cache.del'), cleanupKeys.map(key => [key]));
        assert.deepEqual(argsFor('markRankingsFinalized'), [[contest._id]]);
        assert.deepEqual(names(), ['findEndedUnfinalized', 'findSubmissionsForRanking', 'populateRankingUsers',
            'saveFinalRanking', 'cache.set', ...cleanupKeys.map(() => 'cache.del'), 'markRankingsFinalized']);
        assert.deepEqual(result, label === 'admin' ? {
            data: { finalizedContests: ['Weekly'] }, message: 'Successfully finalized 1 contest(s).',
        } : undefined);
    });

    test(`${label} finalization with no ended contests does not calculate, persist or cache rankings`, async () => {
        finalizationSetup([]);
        const result = await service.finalizeEndedContests();
        assert.deepEqual(names(), ['findEndedUnfinalized']);
        assert.deepEqual(result, label === 'admin'
            ? { data: null, message: 'No contests require finalization at this time.' } : undefined);
    });

    for (const failureAt of ['findSubmissionsForRanking', 'saveFinalRanking', 'cache.set', 'cache.del', 'markRankingsFinalized']) {
        test(`${label} finalization stops after ${failureAt} failure and does not process the next contest`, async () => {
            finalizationSetup([contest, { ...contest, _id: 'next' }]);
            const failure = new Error(`Failure at ${failureAt}`);
            handlers[failureAt] = async () => { throw failure; };
            if (label === 'admin') await assert.rejects(service.finalizeEndedContests(), error => error === failure);
            else {
                assert.equal(await service.finalizeEndedContests(), undefined);
                assert.deepEqual(console.error.mock.calls[0].arguments, ['Error in finalizeEndedContests:', failure]);
            }
            assert.equal(names().at(-1), failureAt, 'no downstream persistence or cache operation after failure');
            assert.equal(argsFor('findSubmissionsForRanking').length, 1);
            if (failureAt !== 'markRankingsFinalized') assert.equal(argsFor('markRankingsFinalized').length, 0);
        });
    }
}

test('scheduled finalization retains legacy startDate fallback when calculating penalties', async () => {
    finalizationSetup([{ ...contest, startTime: undefined, startDate: startTime }]);
    await finalizer.finalizeEndedContests();
    assert.deepEqual(argsFor('saveFinalRanking'), [[contest._id, expectedRankings]]);
});
