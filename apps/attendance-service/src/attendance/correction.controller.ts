import type { Metadata } from "@grpc/grpc-js";
import { Controller } from "@nestjs/common";
import { GrpcMethod } from "@nestjs/microservices";
import type { CorrectionEvidenceRequest__Output } from "@wfh/contracts/generated/attendance/v1/CorrectionEvidenceRequest";
import type { ListCorrectionsRequest__Output } from "@wfh/contracts/generated/attendance/v1/ListCorrectionsRequest";
import type { ReviewCorrectionRequest__Output } from "@wfh/contracts/generated/attendance/v1/ReviewCorrectionRequest";
import type { SubmitCorrectionRequest__Output } from "@wfh/contracts/generated/attendance/v1/SubmitCorrectionRequest";
import { serviceConfig } from "../config";
import { CorrectionService } from "./correction.service";

@Controller()
export class CorrectionController {
  constructor(private readonly corrections: CorrectionService) {}

  @GrpcMethod(serviceConfig.rpcServiceName, "SubmitCorrection")
  submit(request: SubmitCorrectionRequest__Output, metadata: Metadata) {
    return this.corrections.submit(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ListCorrections")
  list(request: ListCorrectionsRequest__Output, metadata: Metadata) {
    return this.corrections.list(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ReviewCorrection")
  review(request: ReviewCorrectionRequest__Output, metadata: Metadata) {
    return this.corrections.review(request, metadata);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ResolveCorrectionEvidence")
  resolveEvidence(
    request: CorrectionEvidenceRequest__Output,
    metadata: Metadata,
  ) {
    return this.corrections.resolveEvidence(request.correctionId, metadata);
  }
}
