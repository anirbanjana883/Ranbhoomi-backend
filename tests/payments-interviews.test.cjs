// Run from the backend directory:
// node --experimental-vm-modules --test tests/payments-interviews.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const backend = path.resolve(__dirname, '..');
const paymentService = 'features/payments/service/paymentService.js';
const paymentRepository = 'features/payments/repository/paymentRepository.js';
const webhookController = 'features/payments/controller/webhookController.js';
const interviewService = 'features/interviews/service/interviewService.js';
const interviewRepository = 'features/interviews/repository/interviewRepository.js';
const secret = 'test-only-webhook-secret';
const plain = (value) => JSON.parse(JSON.stringify(value));
const sign = (body) => crypto.createHmac('sha256', secret).update(body).digest('hex');
const captured = () => Buffer.from(JSON.stringify({
  event: 'payment.captured',
  payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', notes: { project: 'Ranbhoomi' } } } },
}));

// Load the actual source unchanged. The allowlist prevents accidentally loading
// any real database, Redis or provider module, even if production imports change.
async function load(entry, overrides = {}) {
  assert.equal(typeof vm.SourceTextModule, 'function', 'Run with --experimental-vm-modules');
  const context = vm.createContext({
    Buffer, Date,
    process: { env: { RAZORPAY_WEBHOOK_SECRET: secret, RAZORPAY_KEY_SECRET: secret, RAZORPAY_KEY_ID: 'test_key' } },
    console: { log() {}, error() {} },
  });
  const mocks = new Map(Object.entries({
    crypto: { default: crypto },
    uuid: { v4: () => 'generated-room' },
    ...overrides,
  }).map(([name, exports]) => [name.includes('/') ? path.resolve(backend, name) : name, exports]));
  const allowed = new Set([
    paymentService, paymentRepository, webhookController,
    'features/payments/controller/paymentController.js',
    interviewService, interviewRepository,
    'features/interviews/controller/interviewController.js',
    'utils/ApiError.js', 'utils/ApiResponse.js', 'utils/asyncHandler.js', 'config/plans.js',
  ].map((name) => path.resolve(backend, name)));
  const modules = new Map();
  async function get(identifier) {
    if (modules.has(identifier)) return modules.get(identifier);
    let module;
    if (mocks.has(identifier)) {
      const exports = mocks.get(identifier);
      module = new vm.SyntheticModule(Object.keys(exports), function () {
        for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
      }, { context, identifier });
    } else {
      assert.ok(allowed.has(identifier), `Unmocked dependency: ${identifier}`);
      module = new vm.SourceTextModule(await readFile(identifier, 'utf8'), { context, identifier });
    }
    modules.set(identifier, module);
    await module.link((specifier, parent) => get(specifier.startsWith('.')
      ? path.resolve(path.dirname(parent.identifier), specifier) : specifier));
    return module;
  }
  const module = await get(path.resolve(backend, entry));
  await module.evaluate();
  return module.namespace;
}

function response() {
  return {
    statusCode: undefined, body: undefined,
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; return this; },
    json(body) { this.body = body; return this; },
  };
}

async function webhook(repository, rawBody = captured(), signature = sign(rawBody)) {
  const controller = await load(webhookController, { [paymentRepository]: { paymentRepository: repository } });
  const res = response();
  await controller.razorpayWebhook({ body: rawBody, headers: { 'x-razorpay-signature': signature } }, res);
  return res;
}

test('webhook rejects missing/invalid signatures before parsing or repository access', async () => {
  const forbidden = new Proxy({}, { get() { assert.fail('Repository accessed before signature validation'); } });
  for (const signature of ['', undefined, 'bad-signature']) {
    const controller = await load(webhookController, { [paymentRepository]: { paymentRepository: forbidden } });
    const res = response();
    await controller.razorpayWebhook({ body: Buffer.from('not JSON'), headers: { 'x-razorpay-signature': signature } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body, 'Invalid signature');
  }
});

test('webhook authenticates exact raw bytes, not a reserialized JSON payload', async () => {
  const compact = captured();
  const spaced = Buffer.from(JSON.stringify(JSON.parse(compact), null, 2));
  let reads = 0;
  const repository = { findTransaction: async () => { reads++; return null; } };
  const rejected = await webhook(repository, spaced, sign(compact));
  assert.equal(rejected.statusCode, 400);
  assert.equal(reads, 0);
  const accepted = await webhook(repository, spaced, sign(spaced));
  assert.equal(accepted.statusCode, 200);
  assert.equal(accepted.body, 'Transaction not found');
  assert.equal(reads, 1);
  const malformed = Buffer.from('not JSON');
  const invalidPayload = await webhook(repository, malformed, sign(malformed));
  assert.equal(invalidPayload.statusCode, 500);
  assert.equal(invalidPayload.body, 'Internal Server Error');
});

test('captured-payment retry returns Already processed without activating again', async () => {
  const transaction = { status: 'Pending', userId: 'user_1', planType: 'Pro' };
  let activations = 0;
  const repository = {
    findTransaction: async (orderId) => { assert.equal(orderId, 'order_1'); return transaction; },
    activateSubscription: async (record, paymentId, expiry) => {
      assert.equal(record, transaction);
      assert.equal(paymentId, 'pay_1');
      assert.ok(expiry > new Date());
      activations++;
      transaction.status = 'Success';
      return true;
    },
  };
  const first = await webhook(repository);
  assert.equal(first.statusCode, 200);
  assert.equal(first.body, 'Webhook processed');
  const retry = await webhook(repository);
  assert.equal(retry.statusCode, 200);
  assert.equal(retry.body, 'Already processed');
  assert.equal(activations, 1);
});

test('webhook preserves rollback and unexpected-failure response distinctions', async () => {
  const repository = {
    findTransaction: async () => ({ status: 'Pending' }),
    activateSubscription: async () => false,
  };
  const rollback = await webhook(repository);
  assert.equal(rollback.statusCode, 500);
  assert.equal(rollback.body, 'Server Error - Rolled back');
  repository.activateSubscription = async () => { throw new Error('session unavailable'); };
  const failure = await webhook(repository);
  assert.equal(failure.statusCode, 500);
  assert.equal(failure.body, 'Internal Server Error');
});

for (const failure of [null, 'user', 'ledger', 'commit']) {
  test(`payment repository owns shared session and ${failure ? `rollback on ${failure} failure` : 'commit'}`, async () => {
    const calls = [];
    const session = {
      startTransaction() { calls.push('begin'); },
      async commitTransaction() { calls.push('commit'); if (failure === 'commit') throw new Error('commit failed'); },
      async abortTransaction() { calls.push('abort'); },
      endSession() { calls.push('end'); },
    };
    const expiry = new Date('2030-01-01');
    const transaction = {
      userId: 'user_1', planType: 'Pro', status: 'Pending',
      async save(options) {
        calls.push('ledger');
        assert.equal(options.session, session);
        assert.equal(this.status, 'Success');
        assert.equal(this.paymentId, 'pay_1');
        if (failure === 'ledger') throw new Error('save failed');
      },
    };
    const { paymentRepository: repository } = await load(paymentRepository, {
      razorpay: { default: class { constructor() { this.orders = {}; } } },
      mongoose: { default: { startSession: async () => { calls.push('session'); return session; } } },
      'features/users/model/userModel.js': { default: {
        async findByIdAndUpdate(userId, update, options) {
          calls.push('user');
          assert.equal(userId, 'user_1');
          assert.equal(update.subscriptionPlan, 'Pro');
          assert.equal(update.subscriptionExpiresAt, expiry);
          assert.equal(options.session, session);
          if (failure === 'user') throw new Error('update failed');
        },
      } },
      'features/payments/model/transactionModel.js': { default: {} },
    });
    assert.equal(await repository.activateSubscription(transaction, 'pay_1', expiry), !failure);
    const expected = ['session', 'begin', 'user'];
    if (failure !== 'user') expected.push('ledger');
    if (!failure || failure === 'commit') expected.push('commit');
    if (failure) expected.push('abort');
    expected.push('end');
    assert.deepEqual(calls, expected);
  });
}

test('interview ending enforces ownership and completion before cache or persistence writes', async () => {
  const session = { interviewer: 'owner', status: 'Live' };
  const service = await load(interviewService, { [interviewRepository]: { interviewRepository: {
    find: async () => session,
    getCachedEditor: () => assert.fail('Unauthorized cache access'),
    archive: () => assert.fail('Unauthorized archive'),
    clearCachedEditor: () => assert.fail('Unauthorized cleanup'),
  } } });
  await assert.rejects(service.endInterviewSession({ roomID: 'room', userId: 'candidate' }), {
    code: 'FORBIDDEN', message: 'Only the interviewer can end this session',
  });
  session.status = 'Completed';
  await assert.rejects(service.endInterviewSession({ roomID: 'room', userId: 'owner' }), {
    code: 'COMPLETED', message: 'Interview is already completed',
  });
});

test('interview archive precedes Redis cleanup and a failed archive retains cached work', async () => {
  for (const failArchive of [false, true]) {
    const calls = [];
    const session = { interviewer: 'owner', status: 'Live' };
    const service = await load(interviewService, { [interviewRepository]: { interviewRepository: {
      find: async () => session,
      getCachedEditor: async () => ['final code', 'javascript'],
      archive: async (record, updates) => {
        calls.push('archive');
        assert.equal(record, session);
        assert.equal(updates.status, 'Completed');
        assert.equal(updates.code, 'final code');
        assert.equal(updates.language, 'javascript');
        assert.ok(updates.endedAt instanceof Date);
        if (failArchive) throw new Error('archive failed');
        Object.assign(record, updates);
      },
      clearCachedEditor: async (roomID) => { assert.equal(roomID, 'room'); calls.push('clear'); },
    } } });
    const ending = service.endInterviewSession({ roomID: 'room', userId: 'owner' });
    if (failArchive) await assert.rejects(ending, /archive failed/);
    else assert.equal(await ending, session);
    assert.deepEqual(calls, failArchive ? ['archive'] : ['archive', 'clear']);
  }
});

test('concurrent candidate claims use conditional Mongo update and only the winner gets candidate role', async () => {
  const initial = { roomID: 'room', interviewer: 'owner', candidate: null, status: 'Scheduled', code: 'DB code', language: 'python' };
  let stored = { ...initial };
  let claims = 0;
  const service = await load(interviewService, {
    'features/interviews/model/interviewSessionModel.js': { default: {
      findOne(filter) {
        assert.deepEqual(plain(filter), { roomID: 'room' });
        return { populate: () => ({ lean: async () => ({ ...initial }) }) };
      },
      findOneAndUpdate(filter, updates, options) {
        claims++;
        assert.deepEqual(plain(filter), { roomID: 'room', candidate: null });
        assert.deepEqual(plain(options), { new: true, lean: true });
        assert.equal(updates.status, 'Live');
        assert.ok(updates.startedAt instanceof Date);
        let result = null;
        if (stored.candidate === null) { stored = { ...stored, ...updates }; result = { ...stored }; }
        return { populate: async (field) => { assert.equal(field, 'problem'); return result; } };
      },
    } },
    'config/redis.js': { default: { get: async () => null } },
  });
  const results = await Promise.all(['candidate-a', 'candidate-b'].map((userId) => service.getInterviewSession({ roomID: 'room', userId })));
  assert.equal(claims, 2);
  assert.deepEqual(results.map((result) => result.role).sort(), ['candidate', 'observer']);
  assert.equal(results.find((result) => result.role === 'candidate').candidate, stored.candidate);
});

test('interviewer never claims candidate slot and Redis read failure falls back to database', async () => {
  const session = { interviewer: 'owner', candidate: null, code: 'saved', language: 'python' };
  const service = await load(interviewService, { [interviewRepository]: { interviewRepository: {
    findPopulated: async () => session,
    claimCandidate: () => assert.fail('Interviewer must not claim the candidate slot'),
    getCachedEditor: async () => { throw new Error('Redis unavailable'); },
  } } });
  const result = await service.getInterviewSession({ roomID: 'room', userId: 'owner' });
  assert.equal(result.role, 'interviewer');
  assert.equal(result.code, 'saved');
  assert.equal(result.language, 'python');
});
