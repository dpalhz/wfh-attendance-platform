#!/usr/bin/env bash
set -euo pipefail
umask 077

directory=${1:-.secrets/grpc}
mkdir -p "$directory"

if [[ ! -f "$directory/ca.key" && ! -f "$directory/ca.crt" ]]; then
  openssl req -new -x509 -newkey rsa:2048 -nodes -sha256 -days 30 \
    -subj '/CN=WFH Local gRPC CA' \
    -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' \
    -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -keyout "$directory/ca.key" -out "$directory/ca.crt"
fi
if [[ ! -f "$directory/ca.key" || ! -f "$directory/ca.crt" ]]; then
  printf 'Local gRPC CA is incomplete in %s. Supply both ca.key and ca.crt.\n' "$directory" >&2
  exit 1
fi

for peer in gateway auth employee attendance storage; do
  key="$directory/$peer.key"
  cert="$directory/$peer.crt"
  if [[ -f "$cert" ]]; then
    if [[ ! -f "$key" ]]; then
      printf 'Missing private key for existing %s certificate.\n' "$peer" >&2
      exit 1
    fi
    continue
  fi
  if [[ ! -f "$key" ]]; then
    openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$key"
  fi
  openssl req -new -key "$key" -subj "/CN=$peer.wfh.internal" |
    openssl x509 -req -sha256 -days 30 -CA "$directory/ca.crt" \
      -CAkey "$directory/ca.key" -set_serial "0x01$(openssl rand -hex 15)" \
      -extfile <(printf '%s\n' \
        'basicConstraints=critical,CA:FALSE' \
        'keyUsage=critical,digitalSignature,keyEncipherment' \
        'extendedKeyUsage=serverAuth,clientAuth' \
        "subjectAltName=DNS:$peer.wfh.internal") \
      -out "$cert"
done

private_key="$directory/identity-signing.key"
public_key="$directory/identity-signing.pub"
if [[ ! -f "$private_key" && -f "$public_key" ]]; then
  printf 'Missing private key for the existing identity signing public key.\n' >&2
  exit 1
fi
if [[ ! -f "$private_key" ]]; then
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$private_key"
fi
if [[ ! -f "$public_key" ]]; then
  openssl pkey -in "$private_key" -pubout -out "$public_key"
fi
