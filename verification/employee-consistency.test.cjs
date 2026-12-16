const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const { beforeEach, test } = require("node:test");

process.env.EMPLOYEE_EMAIL_ENCRYPTION_KEY ??= randomBytes(32).toString("hex");
process.env.EMPLOYEE_EMAIL_BLIND_INDEX_KEY ??= randomBytes(32).toString("hex");

const employeeRequire = createRequire(
  require.resolve("../apps/employee-service/package.json"),
);
const { status } = employeeRequire("@grpc/grpc-js");
const { Logger } = employeeRequire("@nestjs/common");
const runtime = employeeRequire("@wfh/runtime");
const {
  EmployeeService,
} = require("../apps/employee-service/dist/employee/employee.service");
const {
  EmployeeEmail,
} = require("../apps/employee-service/dist/employee/employee-email");

runtime.configureLogging("employee-verification", "silent");
Logger.overrideLogger(new runtime.StructuredNestLogger());

const admin = {
  userId: "00000000-0000-4000-8000-0000000000a1",
  role: "ROLE_ADMIN",
  mustChangePassword: false,
  sessionId: "00000000-0000-4000-8000-0000000000a2",
  sessionVersion: 1,
};

function employeeActor(employeeId) {
  return {
    userId: randomUUID(),
    employeeId,
    role: "ROLE_EMPLOYEE",
    mustChangePassword: false,
    sessionId: randomUUID(),
    sessionVersion: 1,
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function rpcError(code) {
  const error = new Error(status[code]);
  error.code = code;
  return error;
}

function grpcCode(error) {
  return typeof error?.getError === "function"
    ? error.getError().code
    : error?.code;
}

/** Runs work as one incoming request, as the gRPC interceptor would. */
function asRequest(
  identity,
  work,
  { controller = new AbortController(), timeoutMs = 5000 } = {},
) {
  const context = runtime.createRequestContext({
    requestId: randomUUID(),
    signal: controller.signal,
    deadline: Date.now() + timeoutMs,
  });
  if (identity)
    context.authentication = { identity, token: "verified-internal-token" };
  return { context, result: runtime.withRequestContext(context, work) };
}

/** In-memory employees table with MysqlDatabase's commit, rollback and cancellation checks. */
class FakeEmployeeRepository {
  rows = new Map();
  failMarkReady = false;

  async insertDraft(id, actorId, input) {
    runtime.throwIfRequestCancelled();
    if (this.rows.has(id)) {
      const error = new Error("Duplicate entry");
      error.code = "ER_DUP_ENTRY";
      throw error;
    }
    this.rows.set(id, {
      id,
      ...input,
      status: "INACTIVE",
      lifecycleState: "PROVISIONING",
      createdBy: actorId,
      updatedBy: actorId,
      deletedAt: null,
    });
  }

  async findById(id) {
    runtime.throwIfRequestCancelled();
    const row = this.rows.get(id);
    return row && !row.deletedAt && row.lifecycleState === "READY"
      ? { ...row }
      : null;
  }

  async staleOperations() {
    runtime.throwIfRequestCancelled();
    return [...this.rows.values()]
      .filter((row) => !row.deletedAt && row.lifecycleState !== "READY")
      .map(({ id, lifecycleState }) => ({ id, lifecycleState }));
  }

  async transaction(work) {
    runtime.throwIfRequestCancelled();
    const connection = {
      pending: new Map([...this.rows].map(([id, row]) => [id, { ...row }])),
    };
    const result = await work(connection);
    runtime.throwIfRequestCancelled();
    this.rows = connection.pending;
    return result;
  }

  async lock(connection, id) {
    runtime.throwIfRequestCancelled();
    const row = connection.pending.get(id);
    return row ? { ...row } : null;
  }

  async markReady(connection, id, actorId) {
    runtime.throwIfRequestCancelled();
    if (this.failMarkReady) throw new Error("Connection lost.");
    Object.assign(connection.pending.get(id), {
      lifecycleState: "READY",
      status: "ACTIVE",
      updatedBy: actorId,
    });
  }

  async requestDeletion(connection, id, actorId) {
    runtime.throwIfRequestCancelled();
    Object.assign(connection.pending.get(id), {
      lifecycleState: "DELETING",
      updatedBy: actorId,
    });
  }

  async softDelete(connection, id, actorId) {
    runtime.throwIfRequestCancelled();
    Object.assign(connection.pending.get(id), {
      status: "INACTIVE",
      deletedAt: new Date().toISOString(),
      updatedBy: actorId,
    });
  }
}

/** Auth Service peer that keeps Auth's own state: accounts, cancellation tombstones and deactivations. */
class FakeAuthPeer {
  accounts = new Map();
  tombstones = new Set();
  deactivated = new Set();
  calls = { provision: 0, cancel: 0, deactivate: 0 };
  provisionBehaviour = "commit";
  unavailable = false;
  onCancel;
  inFlight;

  async checkEmailAvailable() {
    runtime.requireRequestIdentity();
  }

  async provision(employeeId) {
    this.calls.provision += 1;
    assert.equal(runtime.requireRequestIdentity().role, "ROLE_ADMIN");
    if (this.tombstones.has(employeeId) || this.accounts.has(employeeId))
      throw rpcError(status.ALREADY_EXISTS);
    if (this.provisionBehaviour === "fail-before-commit")
      throw rpcError(status.UNAVAILABLE);
    this.accounts.set(employeeId, { userId: randomUUID() });
    if (this.provisionBehaviour === "fail-after-commit")
      throw rpcError(status.DEADLINE_EXCEEDED);
    if (this.provisionBehaviour === "wait-for-cancel") {
      const signal = runtime.requestSignal();
      this.inFlight?.resolve();
      await new Promise((resolve) =>
        signal.addEventListener("abort", resolve, { once: true }),
      );
      runtime.throwIfRequestCancelled();
    }
    return {
      userId: this.accounts.get(employeeId).userId,
      username: `user-${employeeId.slice(0, 8)}`,
      temporaryPassword: "Temp-Password-1",
    };
  }

  async cancel(employeeId) {
    this.calls.cancel += 1;
    this.onCancel?.();
    runtime.throwIfRequestCancelled();
    if (this.unavailable) throw rpcError(status.UNAVAILABLE);
    this.tombstones.add(employeeId);
    this.accounts.delete(employeeId);
  }

  async deactivate(employeeId) {
    this.calls.deactivate += 1;
    runtime.throwIfRequestCancelled();
    if (this.unavailable) throw rpcError(status.UNAVAILABLE);
    this.deactivated.add(employeeId);
  }

  async resetPassword() {
    return {
      userId: randomUUID(),
      username: "user",
      temporaryPassword: "Temp-Password-1",
    };
  }
}

let repository;
let auth;
let employees;

beforeEach(() => {
  repository = new FakeEmployeeRepository();
  auth = new FakeAuthPeer();
  employees = new EmployeeService(repository, new EmployeeEmail(), auth);
});

function createRequest(operationId = randomUUID()) {
  return {
    operationId,
    employeeNumber: `EMP-${operationId.slice(0, 8)}`,
    fullName: "Verification Employee",
    email: `${operationId.slice(0, 8)}@example.test`,
  };
}

async function createEmployee(request = createRequest()) {
  const { result } = asRequest(admin, () => employees.create(request));
  return result;
}

test("admins read any employee, employees only themselves, and missing identities are rejected", async () => {
  const { employee } = await createEmployee();
  const own = employee.employeeId;
  const other = (await createEmployee()).employee.employeeId;

  assert.equal(
    (await asRequest(admin, () => employees.get(other)).result).employeeId,
    other,
  );
  assert.equal(
    (await asRequest(employeeActor(own), () => employees.get(own)).result)
      .employeeId,
    own,
  );
  await assert.rejects(
    asRequest(employeeActor(own), () => employees.get(other)).result,
    (error) => grpcCode(error) === status.PERMISSION_DENIED,
  );
  await assert.rejects(
    asRequest(employeeActor(own), () => employees.list({})).result,
    (error) => grpcCode(error) === status.PERMISSION_DENIED,
  );
  await assert.rejects(
    asRequest(employeeActor(own), () => employees.create(createRequest()))
      .result,
    (error) => grpcCode(error) === status.PERMISSION_DENIED,
  );
  await assert.rejects(
    asRequest(undefined, () => employees.get(own)).result,
    (error) => grpcCode(error) === status.UNAUTHENTICATED,
  );
});

test("an Auth failure before its commit rolls back and cancels the draft", async () => {
  auth.provisionBehaviour = "fail-before-commit";
  const request = createRequest();
  await assert.rejects(
    createEmployee(request),
    (error) => grpcCode(error) === status.UNAVAILABLE,
  );

  const row = repository.rows.get(request.operationId);
  assert.ok(row.deletedAt);
  assert.equal(row.lifecycleState, "PROVISIONING");
  assert.equal(auth.accounts.size, 0);
  assert.ok(auth.tombstones.has(request.operationId));
});

test("a failure after Auth committed compensates the created account", async () => {
  for (const failure of ["auth-response-lost", "local-commit-failed"]) {
    auth.provisionBehaviour =
      failure === "auth-response-lost" ? "fail-after-commit" : "commit";
    repository.failMarkReady = failure === "local-commit-failed";
    const request = createRequest();
    await assert.rejects(createEmployee(request));

    const row = repository.rows.get(request.operationId);
    assert.ok(row.deletedAt, failure);
    assert.notEqual(row.lifecycleState, "READY", failure);
    assert.equal(auth.accounts.has(request.operationId), false, failure);
    assert.ok(auth.tombstones.has(request.operationId), failure);
  }
});

test("compensation still runs after the original request was cancelled, under the same request ID", async () => {
  auth.provisionBehaviour = "wait-for-cancel";
  auth.inFlight = deferred();
  let compensation;
  auth.onCancel = () => {
    compensation = {
      requestId: runtime.requestContext().requestId,
      aborted: runtime.requestSignal().aborted,
      remaining: runtime.remainingRequestTime(),
    };
  };
  const controller = new AbortController();
  const request = createRequest();
  const { context, result } = asRequest(
    admin,
    () => employees.create(request),
    { controller },
  );
  await auth.inFlight.promise;
  controller.abort(new runtime.RequestCancelledError());

  await assert.rejects(
    result,
    (error) => error instanceof runtime.RequestCancelledError,
  );
  assert.equal(compensation.requestId, context.requestId);
  assert.equal(compensation.aborted, false);
  assert.ok(compensation.remaining > 0);
  assert.ok(repository.rows.get(request.operationId).deletedAt);
  assert.ok(auth.tombstones.has(request.operationId));
});

test("reconciliation finishes compensation that failed during the request, exactly once", async () => {
  auth.provisionBehaviour = "fail-after-commit";
  auth.unavailable = true;
  const request = createRequest();
  await assert.rejects(createEmployee(request));
  assert.equal(repository.rows.get(request.operationId).deletedAt, null);
  assert.ok(auth.accounts.has(request.operationId));

  auth.unavailable = false;
  await employees.reconcile();
  await employees.reconcile();

  assert.ok(repository.rows.get(request.operationId).deletedAt);
  assert.equal(auth.accounts.has(request.operationId), false);
  assert.equal(auth.calls.cancel, 2);
});

test("reconciliation completes a deletion whose Auth deactivation failed", async () => {
  const { employee } = await createEmployee();
  auth.unavailable = true;
  await assert.rejects(
    asRequest(admin, () => employees.deactivate(employee.employeeId)).result,
  );
  assert.equal(
    repository.rows.get(employee.employeeId).lifecycleState,
    "DELETING",
  );

  auth.unavailable = false;
  await employees.reconcile();
  assert.ok(repository.rows.get(employee.employeeId).deletedAt);
  assert.ok(auth.deactivated.has(employee.employeeId));
});

test("a repeated operation ID never provisions a second account", async () => {
  const request = createRequest();
  await createEmployee(request);
  await assert.rejects(
    createEmployee(request),
    (error) => grpcCode(error) === status.ALREADY_EXISTS,
  );
  assert.equal(auth.calls.provision, 1);
  assert.equal(auth.accounts.size, 1);

  auth.provisionBehaviour = "fail-before-commit";
  const cancelled = createRequest();
  await assert.rejects(createEmployee(cancelled));
  auth.provisionBehaviour = "commit";
  await assert.rejects(
    createEmployee(cancelled),
    (error) => grpcCode(error) === status.ALREADY_EXISTS,
  );
  assert.equal(auth.accounts.has(cancelled.operationId), false);
});
