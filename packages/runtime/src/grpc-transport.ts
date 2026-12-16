import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  credentials,
  ServerCredentials,
  status,
  type ServerUnaryCall,
} from "@grpc/grpc-js";
import { RpcException } from "@nestjs/microservices";
import {
  grpcOptions,
  grpcServices,
  serviceNames,
  type ServiceName,
} from "@wfh/contracts";
import { rpcClientLogging } from "./rpc-logging";

type AuthContext = ReturnType<
  ServerUnaryCall<unknown, unknown>["getAuthContext"]
>;

type Peer = "gateway" | ServiceName;

const peers: readonly Peer[] = ["gateway", ...serviceNames];
const materials = new Map<Peer, { ca: Buffer; key: Buffer; cert: Buffer }>();

function dnsName(peer: Peer): string {
  return `${peer}.wfh.internal`;
}

function material(peer: Peer) {
  const cached = materials.get(peer);
  if (cached) return cached;
  const directory = process.env.INTERNAL_GRPC_TLS_DIR;
  if (!directory)
    throw new Error(
      "Set INTERNAL_GRPC_TLS_DIR to the gRPC certificate directory.",
    );
  const loaded = {
    ca: readFileSync(resolve(directory, "ca.crt")),
    key: readFileSync(resolve(directory, `${peer}.key`)),
    cert: readFileSync(resolve(directory, `${peer}.crt`)),
  };
  materials.set(peer, loaded);
  return loaded;
}

export function grpcClientOptions(
  caller: Peer,
  target: ServiceName,
  url: string,
) {
  const { ca, key, cert } = material(caller);
  const serverName = dnsName(target);
  return {
    ...grpcOptions(target),
    url,
    credentials: credentials.createSsl(ca, key, cert),
    channelOptions: {
      "grpc.ssl_target_name_override": serverName,
      "grpc.default_authority": serverName,
      interceptors: [rpcClientLogging],
    },
  };
}

export function grpcServerCredentials(service: ServiceName) {
  const { ca, key, cert } = material(service);
  return ServerCredentials.createSsl(
    ca,
    [{ private_key: key, cert_chain: cert }],
    true,
  );
}

function servicePeer(context: AuthContext): Peer {
  if (!context.sslPeerCertificate) {
    throw new RpcException({
      code: status.UNAUTHENTICATED,
      message: "Client certificate required.",
    });
  }
  const certificate = new X509Certificate(context.sslPeerCertificate.raw);
  const matches = peers.filter((peer) =>
    certificate.checkHost(dnsName(peer), {
      subject: "never",
      wildcards: false,
    }),
  );
  if (matches.length !== 1) {
    throw new RpcException({
      code: status.UNAUTHENTICATED,
      message: "Unknown service identity.",
    });
  }
  return matches[0];
}

function forbidden() {
  return new RpcException({
    code: status.PERMISSION_DENIED,
    message: "Service cannot call this method.",
  });
}

// Special entries define service-only calls and user calls that can cross another hop.
// Other business methods require a user identity and accept only the Gateway certificate.
const routes: Record<
  ServiceName,
  Record<string, { callers: readonly Peer[]; user: boolean }>
> = {
  auth: {
    Login: { callers: ["gateway"], user: false },
    Refresh: { callers: ["gateway"], user: false },
    Logout: { callers: ["gateway"], user: false },
    ValidateSession: { callers: ["gateway"], user: false },
    ProvisionEmployeeAccount: { callers: ["employee"], user: true },
    ResetEmployeePassword: { callers: ["employee"], user: true },
    CancelEmployeeProvisioning: { callers: ["employee"], user: false },
    DeactivateEmployeeAccount: { callers: ["employee"], user: false },
    CheckEmployeeEmailAvailable: { callers: ["employee"], user: true },
  },
  employee: {
    ResolveEmployeeEmail: { callers: ["auth"], user: false },
    CheckEligibility: { callers: ["attendance"], user: true },
    SearchEmployeeIds: { callers: ["attendance"], user: true },
  },
  attendance: {
    ResolveAttendancePhoto: { callers: ["storage"], user: true },
    ResolveCorrectionEvidence: { callers: ["storage"], user: true },
  },
  storage: {
    GetFile: { callers: ["attendance", "gateway"], user: true },
  },
};

export function authorizeGrpcPeer(
  service: ServiceName,
  path: string,
  context: AuthContext,
) {
  const { package: namespace, service: name } = grpcServices[service];
  if (!path.startsWith(`/${namespace}.${name}/`)) throw forbidden();
  const peer = servicePeer(context);
  const method = path.slice(path.lastIndexOf("/") + 1);
  const rule =
    method === "CheckHealth"
      ? { callers: ["gateway"] as readonly Peer[], user: false }
      : (routes[service][method] ?? {
          callers: ["gateway"] as readonly Peer[],
          user: true,
        });
  if (!rule.callers.includes(peer)) throw forbidden();
  return { method, peer, user: rule.user };
}
