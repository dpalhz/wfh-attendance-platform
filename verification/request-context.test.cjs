const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { request: httpRequest, createServer } = require("node:http");
const { createRequire } = require("node:module");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { after, before, test } = require("node:test");

const runtimeRequire = createRequire(
  require.resolve("../packages/runtime/package.json"),
);
runtimeRequire("reflect-metadata");
const { Metadata, status, credentials } = runtimeRequire("@grpc/grpc-js");
const { Controller, Get, Module, UseGuards } = runtimeRequire("@nestjs/common");
const { NestFactory } = runtimeRequire("@nestjs/core");
const { GrpcMethod, ClientProxyFactory, Transport, RpcException } =
  runtimeRequire("@nestjs/microservices");
const { JwtService } = runtimeRequire("@nestjs/jwt");
const { grpcOptions, grpcServices } = runtimeRequire("@wfh/contracts");
const { firstValueFrom } = runtimeRequire("rxjs");
const runtime = require("../packages/runtime/dist");
const { AuthClient } = require("../apps/api-gateway/dist/auth/auth-client");
const { AuthGuard } = require("../apps/api-gateway/dist/auth/auth.guard");
const { Permissions } = require("../apps/api-gateway/dist/auth/permissions");
const {
  AttendanceClient,
} = require("../apps/api-gateway/dist/attendance/attendance-client");
const { gatewayConfig } = require("../apps/api-gateway/dist/config");
const {
  HttpErrorFilter,
} = require("../apps/api-gateway/dist/http-error.filter");
const { requestLogging } = require("../apps/api-gateway/dist/request-logging");
const {
  requestCancellation,
} = require("../apps/api-gateway/dist/request-cancellation");

const employee = {
  userId: "00000000-0000-4000-8000-000000000001",
  employeeId: "00000000-0000-4000-8000-000000000002",
  sessionId: "00000000-0000-4000-8000-000000000003",
  sessionVersion: 1,
  role: "ROLE_EMPLOYEE",
  mustChangePassword: false,
};
const traceId = "12345678901234567890123456789012";
const grpcClients = [];
const services = [];
let temp;
let gateway;
let gatewayUrl;
let authCalls = 0;
let unavailable = false;
let employeeCalls = 0;
let attendanceCalls = 0;
let employeeReceived;
let attendanceReceived;
let hold;
let directEmployee;
let wrongPeer;
let insecurePeer;
let verificationKey;
let signingKey;

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function address() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const value = `127.0.0.1:${server.address().port}`;
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return value;
}

function controllerFor(contract, method, handler) {
  class TestController {
    call(request, metadata, stream) {
      return handler(request, metadata, stream);
    }
  }
  Controller()(TestController);
  GrpcMethod(grpcServices[contract].service, method)(
    TestController.prototype,
    "call",
    Object.getOwnPropertyDescriptor(TestController.prototype, "call"),
  );
  class ServiceModule {}
  Module({ controllers: [TestController] })(ServiceModule);
  return ServiceModule;
}

async function service(contract, method, handler) {
  const url = await address();
  const app = await runtime.startGrpcService(
    controllerFor(contract, method, handler),
    {
      contract,
      serviceName: `${contract}-verification`,
      logLevel: "silent",
      rpcPayloads: true,
      options: { ...grpcOptions(contract), url },
    },
  );
  services.push(app);
  return url;
}

function client(
  caller,
  contract,
  url,
  options = runtime.grpcClientOptions(caller, contract, url),
) {
  const proxy = ClientProxyFactory.create({
    transport: Transport.GRPC,
    options,
  });
  grpcClients.push(proxy);
  return proxy;
}

function protectedFetch(extra = {}) {
  return fetch(`${gatewayUrl}/protected`, {
    headers: { authorization: "Bearer external", ...extra },
    signal: AbortSignal.timeout(12_000),
  });
}

before(async () => {
  temp = mkdtempSync(join(tmpdir(), "wfh-request-context-"));
  execFileSync("bash", ["infra/grpc/generate-local-credentials.sh", temp], {
    cwd: join(__dirname, ".."),
    stdio: "pipe",
  });
  process.env.INTERNAL_GRPC_TLS_DIR = temp;
  process.env.INTERNAL_IDENTITY_PRIVATE_KEY_FILE = join(
    temp,
    "identity-signing.key",
  );
  process.env.INTERNAL_IDENTITY_PUBLIC_KEY_FILE = join(
    temp,
    "identity-signing.pub",
  );
  signingKey = readFileSync(process.env.INTERNAL_IDENTITY_PRIVATE_KEY_FILE);
  verificationKey = readFileSync(process.env.INTERNAL_IDENTITY_PUBLIC_KEY_FILE);

  const authUrl = await service(
    "auth",
    "ValidateSession",
    (request, metadata) => {
      assert.equal(request.accessToken, "external");
      assert.deepEqual(metadata.get("x-wfh-identity"), []);
      authCalls += 1;
      if (unavailable)
        throw new RpcException({
          code: status.UNAVAILABLE,
          message: "Auth unavailable.",
        });
      return employee;
    },
  );
  const employeeUrl = await service(
    "employee",
    "CheckEligibility",
    async (_, metadata) => {
      employeeCalls += 1;
      employeeReceived = {
        actor: runtime.requireRequestIdentity(),
        request: runtime.requestContext(),
        traceparent: metadata.get("traceparent")[0],
        tracestate: metadata.get("tracestate")[0],
      };
      const current = hold;
      if (current) {
        const signal = runtime.requestSignal();
        signal.addEventListener(
          "abort",
          () => current.aborted.resolve(signal.reason),
          { once: true },
        );
        current.started.resolve();
        await current.aborted.promise;
        runtime.throwIfRequestCancelled();
      }
      return { active: true };
    },
  );
  const testEmployee = client("attendance", "employee", employeeUrl).getService(
    "EmployeeService",
  );
  const attendanceUrl = await service(
    "attendance",
    "GetSchedule",
    (_, metadata) => {
      attendanceCalls += 1;
      attendanceReceived = {
        actor: runtime.requireRequestIdentity(),
        request: runtime.requestContext(),
        traceparent: metadata.get("traceparent")[0],
        authorization: metadata.get("authorization"),
      };
      return runtime
        .callGrpc(9000, (options, outgoing) =>
          testEmployee.checkEligibility(
            { employeeId: employee.employeeId },
            outgoing,
            options,
          ),
        )
        .then(({ active }) => ({ timezone: active ? "Asia/Jakarta" : "" }));
    },
  );
  directEmployee = testEmployee;
  wrongPeer = client("storage", "employee", employeeUrl).getService(
    "EmployeeService",
  );
  insecurePeer = client("attendance", "employee", employeeUrl, {
    ...grpcOptions("employee"),
    url: employeeUrl,
    credentials: credentials.createInsecure(),
  }).getService("EmployeeService");

  const appRequire = createRequire(
    require.resolve("../apps/api-gateway/package.json"),
  );
  const platform = appRequire("@nestjs/platform-express");
  const auth = new AuthClient(client("gateway", "auth", authUrl));
  const attendance = new AttendanceClient(
    client("gateway", "attendance", attendanceUrl),
  );
  class GatewayController {
    protected() {
      return attendance.getSchedule({});
    }
  }
  Controller()(GatewayController);
  const handler = Object.getOwnPropertyDescriptor(
    GatewayController.prototype,
    "protected",
  );
  Get("protected")(GatewayController.prototype, "protected", handler);
  Permissions("schedule.read")(
    GatewayController.prototype,
    "protected",
    handler,
  );
  UseGuards(AuthGuard)(GatewayController.prototype, "protected", handler);
  class GatewayModule {}
  Module({
    controllers: [GatewayController],
    providers: [{ provide: AuthClient, useValue: auth }],
  })(GatewayModule);
  gateway = await NestFactory.create(
    GatewayModule,
    new platform.ExpressAdapter(),
    { logger: false },
  );
  gateway.use(requestLogging("verification", "silent"));
  gateway.use(requestCancellation);
  gateway.useGlobalFilters(new HttpErrorFilter());
  await gateway.listen(0, "127.0.0.1");
  gatewayUrl = await gateway.getUrl();
});

after(async () => {
  for (const clientProxy of grpcClients) clientProxy.close();
  await gateway?.close();
  await Promise.all(services.map((app) => app.close()));
  if (temp) rmSync(temp, { recursive: true, force: true });
});

test("protected HTTP request validates once, ignores injected identity and carries a W3C trace across both RPC hops", async () => {
  const start = authCalls;
  const response = await protectedFetch({
    "x-wfh-identity": "fake",
    "x-user-role": "ROLE_ADMIN",
    "x-request-id": "trace-verification",
    traceparent: `00-${traceId}-0102030405060708-01`,
    tracestate: "test=value",
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).timezone, "Asia/Jakarta");
  assert.equal(authCalls - start, 1);
  assert.deepEqual(attendanceReceived.actor, employee);
  assert.deepEqual(employeeReceived.actor, employee);
  assert.deepEqual(attendanceReceived.authorization, []);
  assert.equal(employeeReceived.request.requestId, "trace-verification");
  assert.equal(employeeReceived.request.tracing.traceId, traceId);
  assert.equal(employeeReceived.tracestate, "test=value");
  assert.equal(
    employeeReceived.request.tracing.parentSpanId,
    employeeReceived.traceparent.split("-")[2],
  );
  assert.notEqual(employeeReceived.traceparent, attendanceReceived.traceparent);
  assert.ok(
    employeeReceived.request.execution.deadline <=
      attendanceReceived.request.execution.deadline + 30,
  );
  assert.ok(
    employeeReceived.request.execution.deadline >=
      attendanceReceived.request.execution.deadline - 100,
  );
});

function rpcWithIdentity(peer, token, unsignedRole = undefined) {
  const metadata = new Metadata();
  if (token) metadata.set("x-wfh-identity", token);
  if (unsignedRole) metadata.set("x-user-role", unsignedRole);
  return firstValueFrom(
    peer.checkEligibility({ employeeId: employee.employeeId }, metadata, {
      deadline: Date.now() + 1500,
    }),
  );
}

function invalidToken(options = {}) {
  const codec = new JwtService();
  return codec.sign(
    {
      role: employee.role,
      employeeId: employee.employeeId,
      mustChangePassword: false,
      sid: employee.sessionId,
      sv: employee.sessionVersion,
    },
    {
      privateKey: signingKey,
      algorithm: "RS256",
      issuer: "wfh-api-gateway",
      audience: "employee",
      subject: employee.userId,
      expiresIn: 30,
      header: { alg: "RS256", typ: "wfh-identity+jwt" },
      ...options,
    },
  );
}

test("forged, expired, missing, wrong-audience, wrong-issuer and wrong-type identities are rejected locally", async () => {
  const valid = runtime.issueInternalIdentity(employee);
  const [header, payload, signature] = valid.split(".");
  const forged = [
    header,
    payload,
    (signature[0] === "A" ? "B" : "A") + signature.slice(1),
  ].join(".");
  const start = employeeCalls;
  for (const token of [
    undefined,
    forged,
    invalidToken({ expiresIn: -1 }),
    invalidToken({ audience: "auth" }),
    invalidToken({ issuer: "other" }),
    invalidToken({ header: { alg: "RS256", typ: "JWT" } }),
  ]) {
    await assert.rejects(rpcWithIdentity(directEmployee, token, "ROLE_ADMIN"), {
      code: status.UNAUTHENTICATED,
    });
  }
  assert.equal(employeeCalls, start);
  assert.deepEqual(await rpcWithIdentity(directEmployee, valid), {
    active: true,
  });
  assert.ok(
    new JwtService().verify(valid, {
      publicKey: verificationKey,
      audience: "employee",
    }),
  );
});

test("identities issued by a gateway clock a few seconds ahead are accepted, but not far-future ones", async () => {
  const issuedAhead = (seconds) =>
    new JwtService().sign(
      {
        role: employee.role,
        employeeId: employee.employeeId,
        mustChangePassword: false,
        sid: employee.sessionId,
        sv: employee.sessionVersion,
        iat: Math.floor(Date.now() / 1000) + seconds,
      },
      {
        privateKey: signingKey,
        algorithm: "RS256",
        issuer: "wfh-api-gateway",
        audience: "employee",
        subject: employee.userId,
        expiresIn: 30,
        header: { alg: "RS256", typ: "wfh-identity+jwt" },
      },
    );
  assert.deepEqual(await rpcWithIdentity(directEmployee, issuedAhead(3)), {
    active: true,
  });
  await assert.rejects(rpcWithIdentity(directEmployee, issuedAhead(10)), {
    code: status.UNAUTHENTICATED,
  });
});

test("RPC payload logs drop secrets and personal data at any depth", () => {
  const logged = runtime.loggablePayload({
    username: "someone@example.test",
    password: "secret",
    employee: {
      employee_id: "id-1",
      fullName: "Budi Santoso",
      email: "a@b.test",
    },
    credentials: { temporaryPassword: "Temp-Secret-1" },
    items: Array.from({ length: 25 }, (_, index) => index),
    photo: Buffer.alloc(2048),
  });
  const text = JSON.stringify(logged);
  for (const secret of [
    "someone@example.test",
    "secret",
    "Budi Santoso",
    "a@b.test",
    "Temp-Secret-1",
  ]) {
    assert.equal(text.includes(secret), false, secret);
  }
  assert.equal(logged.employee.employee_id, "id-1");
  assert.equal(logged.items.length, 21);
  assert.equal(logged.photo, "[2048 bytes]");
});

test("independent mTLS service authorization rejects unauthorized peers even with a valid user identity", async () => {
  const valid = runtime.issueInternalIdentity(employee);
  await assert.rejects(rpcWithIdentity(wrongPeer, valid), {
    code: status.PERMISSION_DENIED,
  });
  await assert.rejects(rpcWithIdentity(insecurePeer, valid), {
    code: status.UNAVAILABLE,
  });
});

test(
  "a disconnected HTTP client cancels nested gRPC calls",
  { timeout: 6000 },
  async () => {
    hold = { started: deferred(), aborted: deferred() };
    try {
      const req = httpRequest(`${gatewayUrl}/protected`, {
        headers: { authorization: "Bearer external" },
      });
      req.on("error", () => {});
      req.end();
      await hold.started.promise;
      req.destroy();
      assert.equal((await hold.aborted.promise).code, status.CANCELLED);
    } finally {
      hold = undefined;
    }
  },
);

test(
  "the HTTP deadline cancels the downstream request and returns 504",
  { timeout: 6000 },
  async () => {
    const originalTimeout = gatewayConfig.requestTimeoutMs;
    gatewayConfig.requestTimeoutMs = 500;
    hold = { started: deferred(), aborted: deferred() };
    try {
      const response = protectedFetch();
      await hold.started.promise;
      assert.equal((await response).status, 504);
      await hold.aborted.promise;
    } finally {
      hold = undefined;
      gatewayConfig.requestTimeoutMs = originalTimeout;
    }
  },
);

test("Auth unavailability fails the HTTP request closed", async () => {
  const start = attendanceCalls;
  unavailable = true;
  try {
    assert.equal((await protectedFetch()).status, 503);
    assert.equal(attendanceCalls, start);
  } finally {
    unavailable = false;
  }
});
