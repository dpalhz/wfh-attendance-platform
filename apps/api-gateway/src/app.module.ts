import { Module } from "@nestjs/common";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { grpcOptions, serviceNames } from "@wfh/contracts";
import { gatewayConfig } from "./config";
import { HealthController } from "./health.controller";
import { HealthService } from "./health.service";

@Module({
  imports: [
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
  controllers: [HealthController],
  providers: [HealthService],
})
export class AppModule {}
