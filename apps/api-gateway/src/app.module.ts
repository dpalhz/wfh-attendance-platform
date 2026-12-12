import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { ThrottlerModule } from "@nestjs/throttler";
import { grpcOptions, serviceNames } from "@wfh/contracts";
import { gatewayConfig } from "./config";
import { AuthClient } from "./auth/auth-client";
import { AuthController } from "./auth/auth.controller";
import { AuthGuard } from "./auth/auth.guard";
import { HealthController } from "./health.controller";
import { HealthService } from "./health.service";

@Module({
  imports: [
    ThrottlerModule.forRoot([gatewayConfig.loginThrottle]),
    ClientsModule.register(
      serviceNames.map((service) => ({
        name: service,
        transport: Transport.GRPC,
        options: {
          ...grpcOptions(service),
          url: gatewayConfig.grpcTarget(service),
        },
      })),
    ),
  ],
  controllers: [HealthController, AuthController],
  providers: [
    HealthService,
    AuthClient,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
