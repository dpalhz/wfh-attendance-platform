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
  submit(request: SubmitCorrectionRequest__Output) {
    return this.corrections.submit(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ListCorrections")
  list(request: ListCorrectionsRequest__Output) {
    return this.corrections.list(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ReviewCorrection")
  review(request: ReviewCorrectionRequest__Output) {
    return this.corrections.review(request);
  }

  @GrpcMethod(serviceConfig.rpcServiceName, "ResolveCorrectionEvidence")
  resolveEvidence(request: CorrectionEvidenceRequest__Output) {
    return this.corrections.resolveEvidence(request.correctionId);
  }
}
