import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

// Run: node --experimental-test-module-mocks --test tests/problems-submissions.test.js
// Mock the infrastructure boundary before importing services: no model, Redis,
// queue, or network initialization occurs, even during the model migration.
let handlers;
const calls = [];
const stub = (name) => (...args) => {
    calls.push([name, ...args]);
    assert.ok(handlers[name], `Unexpected dependency call: ${name}`);
    return handlers[name](...args);
};
const repository = (names) => Object.fromEntries(names.map(name => [name, stub(name)]));

mock.module("../features/problems/repository/problemRepository.js", {
    namedExports: repository([
        "findProblemSolution", "findAcceptedSubmission", "findTestCaseCapacity",
        "newTestCase", "saveTestCase", "linkTestCaseWithinCapacity", "deleteTestCase",
        "startSession", "unlinkTestCase", "deleteTestCaseInSession",
        "findProblemForUpdate", "findDuplicateSlug", "saveProblem",
    ]),
});
mock.module("../features/submissions/repository/submissionRepository.js", {
    namedExports: repository([
        "findOwnedSubmission", "findProblemId", "findProblemSubmissions",
        "createSubmission", "markInternalError",
    ]),
});
mock.module("../config/redis.js", {
    defaultExport: { get: stub("redis.get"), set: stub("redis.set"), del: stub("redis.del"), multi: stub("redis.multi") },
});
mock.module("../config/queue.js", {
    namedExports: { dispatchQueue: { getWaitingCount: stub("queue.depth"), add: stub("queue.add") } },
});

const problems = await import("../features/problems/service/problemService.js");
const submissions = await import("../features/submissions/service/submissionService.js");
beforeEach(() => { handlers = {}; calls.length = 0; });
const errorIs = (statusCode, message) => (error) => {
    assert.equal(error.statusCode, statusCode);
    assert.equal(error.message, message);
    return true;
};
const namedCalls = (name) => calls.filter(call => call[0] === name);

function solutionSetup({ published = true, unlocked = null, accepted = null } = {}) {
    handlers.findProblemSolution = () => ({ _id: "p1", isPublished: published, solution: "secret" });
    handlers.findAcceptedSubmission = () => accepted;
    handlers["redis.get"] = () => unlocked;
    handlers["redis.set"] = () => Promise.resolve("OK");
}

test("unpublished solutions deny contestants before consulting unlocks or accepted submissions", async () => {
    solutionSetup({ published: false, unlocked: "1", accepted: { _id: "s1" } });
    await assert.rejects(problems.getProblemSolution("two-sum", "u1", "user"), errorIs(403,
        "Strict Contest Mode: Solutions are hidden until the arena closes and the problem is published."));
    assert.deepEqual(calls, [["findProblemSolution", "two-sum"]]);
});

for (const role of ["admin", "master"]) {
    test(`${role} can read unpublished solutions without solving`, async () => {
        solutionSetup({ published: false });
        assert.deepEqual(await problems.getProblemSolution("two-sum", "u1", role), { solution: "secret" });
        assert.equal(namedCalls("redis.set").length, 0);
    });
}

test("published solutions require an accepted submission or the exact cached unlock value", async () => {
    solutionSetup({ unlocked: "0" });
    await assert.rejects(problems.getProblemSolution("two-sum", "u1", "user"), errorIs(403,
        "You must successfully solve this problem to view the solution."));
    handlers["redis.get"] = () => "1";
    assert.deepEqual(await problems.getProblemSolution("two-sum", "u1", "user"), { solution: "secret" });
    assert.equal(namedCalls("redis.set").length, 0);
});

test("accepted submissions unlock only the requesting user and problem for thirty days", async () => {
    solutionSetup({ accepted: { _id: "s1" } });
    assert.deepEqual(await problems.getProblemSolution("two-sum", "u1", "user"), { solution: "secret" });
    assert.deepEqual(namedCalls("findAcceptedSubmission"), [["findAcceptedSubmission", "p1", "u1"]]);
    assert.deepEqual(namedCalls("redis.get"), [["redis.get", "solution_unlock:u1:p1"]]);
    assert.deepEqual(namedCalls("redis.set"), [["redis.set", "solution_unlock:u1:p1", "1", { ex: 2592000 }]]);
});

test("missing solutions return 404 even for administrators", async () => {
    handlers.findProblemSolution = () => null;
    await assert.rejects(problems.getProblemSolution("missing", "u1", "admin"), errorIs(404, "Problem not found"));
});

test("status lookup scopes the submission to its owner and conceals inaccessible submissions", async () => {
    const status = { _id: "s1", status: "Accepted", score: 100 };
    handlers.findOwnedSubmission = (id, owner) => id === "s1" && owner === "u1" ? status : null;
    assert.strictEqual(await submissions.getSubmissionStatus("s1", "u1"), status);
    await assert.rejects(submissions.getSubmissionStatus("s1", "u2"), errorIs(404, "Submission not found."));
    assert.deepEqual(calls, [["findOwnedSubmission", "s1", "u1"], ["findOwnedSubmission", "s1", "u2"]]);
});

test("submission history is scoped to the resolved problem and requesting user", async () => {
    handlers.findProblemId = () => ({ _id: "p1" });
    handlers.findProblemSubmissions = () => [{ status: "Wrong Answer" }];
    assert.deepEqual(await submissions.getSubmissionsForProblem("two-sum", "u1"), [{ status: "Wrong Answer" }]);
    assert.deepEqual(calls, [["findProblemId", "two-sum"], ["findProblemSubmissions", "p1", "u1"]]);
});

function submissionSetup() {
    handlers["redis.get"] = () => null;
    handlers["queue.depth"] = () => 0;
    const multi = { incr: stub("rate.incr"), expire: stub("rate.expire"), exec: stub("rate.exec") };
    handlers["redis.multi"] = () => multi;
    handlers["rate.incr"] = handlers["rate.expire"] = () => multi;
    handlers["rate.exec"] = () => [[null, 1], [null, 1]];
    handlers.findProblemId = () => ({ _id: "p1" });
    handlers.createSubmission = () => ({ _id: "s1" });
    handlers["queue.add"] = () => undefined;
}
const submissionData = { slug: "two-sum", language: "PYTHON ", code: "  print(1)  " };

test("submissions persist Queued status and dispatch normalized code with retry settings", async () => {
    submissionSetup();
    assert.deepEqual(await submissions.createSubmission(submissionData, "u1"), { submissionId: "s1" });
    assert.deepEqual(namedCalls("createSubmission"), [["createSubmission", {
        user: "u1", problem: "p1", code: "print(1)", language: "python", status: "Queued",
    }]]);
    assert.deepEqual(namedCalls("queue.add"), [["queue.add", "dispatch-judge", {
        submissionId: "s1", code: "print(1)", language: "python", slug: "two-sum", userId: "u1",
    }, { attempts: 3, backoff: { type: "exponential", delay: 1000 } }]]);
    assert.deepEqual(namedCalls("rate.expire"), [["rate.expire", "rate:sub:u1", 60, "NX"]]);
});

test("queue failure marks the persisted submission Internal Error and reports 503", async () => {
    submissionSetup();
    handlers["queue.add"] = () => { throw new Error("queue unavailable"); };
    handlers.markInternalError = () => undefined;
    await assert.rejects(submissions.createSubmission(submissionData, "u1"), errorIs(503, "Failed to enqueue submission."));
    assert.deepEqual(namedCalls("markInternalError"), [["markInternalError", "s1"]]);
});

test("duplicate active submissions report 429 and never enqueue", async () => {
    submissionSetup();
    handlers.createSubmission = () => { throw Object.assign(new Error("duplicate"), { code: 11000 }); };
    await assert.rejects(submissions.createSubmission(submissionData, "u1"), errorIs(429,
        "You already have an evaluation in progress for this problem."));
    assert.equal(namedCalls("queue.add").length, 0);
});

function testCaseSetup(linked) {
    handlers.findTestCaseCapacity = () => ({ _id: "p1", maxTestCases: 1 });
    handlers.newTestCase = data => ({ _id: "tc1", ...data });
    handlers.saveTestCase = () => undefined;
    handlers.linkTestCaseWithinCapacity = () => linked;
    handlers.deleteTestCase = () => undefined;
    handlers["redis.del"] = () => undefined;
}

test("a lost test-case capacity race removes the orphan and leaves caches intact", async () => {
    testCaseSetup(null);
    await assert.rejects(problems.addTestCaseToProblem("two-sum", { input: "1", expectedOutput: "2" }),
        errorIs(400, "Cannot exceed maximum test cases limit."));
    assert.deepEqual(namedCalls("linkTestCaseWithinCapacity"), [["linkTestCaseWithinCapacity", "p1", "tc1"]]);
    assert.deepEqual(namedCalls("deleteTestCase"), [["deleteTestCase", "tc1"]]);
    assert.equal(namedCalls("redis.del").length, 0);
    assert.ok(calls.findIndex(c => c[0] === "saveTestCase") < calls.findIndex(c => c[0] === "linkTestCaseWithinCapacity"));
});

test("successfully linked test cases retain their sample flag and invalidate evaluation caches", async () => {
    testCaseSetup({ _id: "p1" });
    assert.deepEqual(await problems.addTestCaseToProblem("two-sum", { input: "1", expectedOutput: "2", isSample: true }),
        { _id: "tc1", problem: "p1", input: "1", expectedOutput: "2", isSample: true });
    assert.equal(namedCalls("deleteTestCase").length, 0);
    assert.deepEqual(namedCalls("redis.del"), [["redis.del", "eval_data:two-sum"], ["redis.del", "samples:two-sum"]]);
});

// A session double verifies callback/session propagation and commit ordering;
// database rollback itself remains MongoDB's responsibility.
function transactionSetup() {
    const events = [];
    const session = {
        async withTransaction(work, options) {
            events.push(["begin", options]);
            try { await work(); events.push(["commit"]); }
            catch (error) { events.push(["abort"]); throw error; }
        },
        endSession() { events.push(["end"]); },
    };
    handlers.startSession = () => session;
    handlers["redis.del"] = key => events.push(["cache", key]);
    return { session, events };
}

test("test-case deletion uses one transaction and invalidates caches only after commit", async () => {
    const { session, events } = transactionSetup();
    handlers.unlinkTestCase = (id, activeSession) => {
        assert.equal(id, "tc1"); assert.strictEqual(activeSession, session);
        events.push(["unlink"]); return { slug: "two-sum" };
    };
    handlers.deleteTestCaseInSession = (id, activeSession) => {
        assert.equal(id, "tc1"); assert.strictEqual(activeSession, session); events.push(["delete"]);
    };
    assert.equal(await problems.deleteTestCaseFromProblem("tc1"), null);
    assert.deepEqual(events, [
        ["begin", { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }],
        ["unlink"], ["delete"], ["commit"], ["end"],
        ["cache", "eval_data:two-sum"], ["cache", "samples:two-sum"],
    ]);
});

test("test-case deletion failure propagates through the transaction without invalidating caches", async () => {
    const { events } = transactionSetup();
    const failure = new Error("delete failed");
    handlers.unlinkTestCase = () => ({ slug: "two-sum" });
    handlers.deleteTestCaseInSession = () => { throw failure; };
    await assert.rejects(problems.deleteTestCaseFromProblem("tc1"), error => error === failure);
    assert.ok(events.some(e => e[0] === "abort"));
    assert.ok(!events.some(e => e[0] === "commit" || e[0] === "cache"));
});

test("unlinked test cases abort with 404 before deleting any test-case document", async () => {
    const { events } = transactionSetup();
    handlers.unlinkTestCase = () => null;
    await assert.rejects(problems.deleteTestCaseFromProblem("tc1"), errorIs(404, "Test case not linked to any active problem"));
    assert.equal(namedCalls("deleteTestCaseInSession").length, 0);
    assert.ok(events.some(e => e[0] === "abort"));
    assert.equal(namedCalls("redis.del").length, 0);
});

test("renaming a problem saves within the transaction and clears old and new slug caches after commit", async () => {
    const { session, events } = transactionSetup();
    const problem = { _id: "p1", title: "Old Name", slug: "old-name" };
    handlers.findProblemForUpdate = (slug, activeSession) => {
        assert.equal(slug, "old-name"); assert.strictEqual(activeSession, session); return problem;
    };
    handlers.findDuplicateSlug = (slug, id, activeSession) => {
        assert.equal(slug, "new-name"); assert.equal(id, "p1"); assert.strictEqual(activeSession, session); return null;
    };
    handlers.saveProblem = (document, activeSession) => {
        assert.strictEqual(document, problem); assert.strictEqual(activeSession, session);
        assert.equal(document.slug, "new-name"); events.push(["save"]);
    };
    assert.strictEqual(await problems.updateProblem("old-name", { title: "New Name" }), problem);
    assert.deepEqual(events, [
        ["begin", undefined], ["save"], ["commit"], ["end"],
        ["cache", "public:problem:v2:old-name"], ["cache", "eval_data:old-name"], ["cache", "samples:old-name"],
        ["cache", "public:problem:v2:new-name"], ["cache", "eval_data:new-name"], ["cache", "samples:new-name"],
    ]);
});
