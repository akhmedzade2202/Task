#!/bin/bash
# scripts/gen-certs.sh — Generate self-signed mTLS certificates for local development
# For production, use a proper CA (HashiCorp Vault, AWS ACM, cert-manager, etc.)

set -euo pipefail

CERTS_DIR="$(dirname "$0")/../certs"
mkdir -p "$CERTS_DIR"
cd "$CERTS_DIR"

echo "==> Generating CA key and certificate..."
openssl genrsa -out ca.key 4096
openssl req -new -x509 -days 3650 -key ca.key -out ca.crt \
  -subj "/C=AZ/ST=Baku/O=Company/CN=Internal-CA"

echo "==> Generating Auth Gateway client key and CSR..."
openssl genrsa -out client.key 2048
openssl req -new -key client.key -out client.csr \
  -subj "/C=AZ/ST=Baku/O=Company/CN=auth-gateway"

echo "==> Signing client certificate with CA..."
openssl x509 -req -days 365 -in client.csr -CA ca.crt -CAkey ca.key \
  -CAcreateserial -out client.crt

echo "==> Generating User Service server key and CSR..."
openssl genrsa -out server.key 2048
openssl req -new -key server.key -out server.csr \
  -subj "/C=AZ/ST=Baku/O=Company/CN=user-service"

echo "==> Signing server certificate with CA..."
openssl x509 -req -days 365 -in server.csr -CA ca.crt -CAkey ca.key \
  -CAcreateserial -out server.crt \
  -extfile <(printf "subjectAltName=DNS:user-service,DNS:localhost")

echo "==> Cleaning up CSRs..."
rm -f *.csr *.srl

echo ""
echo "✅ Certificates generated in $CERTS_DIR:"
ls -la "$CERTS_DIR"
echo ""
echo "Files:"
echo "  ca.crt      — Certificate Authority (share with all services)"
echo "  client.crt  — Auth Gateway client cert (mount into auth-gateway)"
echo "  client.key  — Auth Gateway client private key (KEEP SECRET)"
echo "  server.crt  — User Service server cert"
echo "  server.key  — User Service server private key (KEEP SECRET)"
