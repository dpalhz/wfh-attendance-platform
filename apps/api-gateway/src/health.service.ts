import { Metadata, type CallOptions } from "@grpc/grpc-js";
import { Inject, Injectable } from "@nestjs/common";
import type { ClientGrpc } from "@nestjs/microservices";
import {
  grpcServices,
  requestIdHeader,
  serviceNames,
  type HealthRequest,
  type HealthResponse,
  type ServiceName,
} from "@wfh/contracts";
import { callGrpc } from "@wfh/runtime";
import type { Observable } from "rxjs";
import { gatewayConfig } from "./config";

interface HealthClient {
  checkHealth(
    request: HealthRequest,
    metadata: Metadata,
    options: CallOptions,
  ): Observable<HealthResponse>;
}

@Injectable()
export class HealthService {
  private readonly clients: Record<ServiceName, ClientGrpc>;

  constructor(
    @Inject("auth") auth: ClientGrpc,
    @Inject("employee") employee: ClientGrpc,
    @Inject("attendance") attendance: ClientGrpc,
    @Inject("storage") storage: ClientGrpc,
  ) {
    this.clients = { auth, employee, attendance, storage };
  }

  async checkReadiness(requestId: string, service?: ServiceName) {
    const metadata = new Metadata();
    metadata.set(requestIdHeader, requestId);
    const services = service ? [service] : serviceNames;

    return Promise.all(
      services.map((name) => {
        const client = this.clients[name].getService<HealthClient>(
          grpcServices[name].service,
        );

        return callGrpc(gatewayConfig.grpcTimeoutMs, (options) =>
          client.checkHealth({}, metadata, options),
        );
      }),
    );
  }
}
