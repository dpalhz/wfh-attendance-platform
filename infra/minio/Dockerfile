FROM golang:1.24-alpine AS build

RUN CGO_ENABLED=0 GOBIN=/out go install -trimpath -ldflags="-s -w" github.com/minio/minio@RELEASE.2025-10-15T17-29-55Z
RUN CGO_ENABLED=0 GOBIN=/out go install -trimpath -ldflags="-s -w" github.com/minio/mc@RELEASE.2025-08-13T08-35-41Z

FROM alpine:3.23

RUN apk add --no-cache ca-certificates curl
COPY --from=build /out/ /usr/local/bin/

ENTRYPOINT ["minio"]
