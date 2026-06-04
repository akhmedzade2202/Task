const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const path = require('path');
const fs = require('fs');
const logger = require('../utils/logger');

let userServiceClient = null;

function createMtlsCredentials() {
  const rootCert = fs.readFileSync(process.env.GRPC_TLS_CA_CERT_PATH);
  const clientCert = fs.readFileSync(process.env.GRPC_TLS_CLIENT_CERT_PATH);
  const clientKey = fs.readFileSync(process.env.GRPC_TLS_CLIENT_KEY_PATH);

  return grpc.credentials.createSsl(rootCert, clientKey, clientCert);
}

function getUserServiceClient() {
  if (userServiceClient) return userServiceClient;

  const PROTO_PATH = path.join(__dirname, '../../../proto/user.proto');
  const packageDef = protoLoader.loadSync(PROTO_PATH, {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
  });

  const userProto = grpc.loadPackageDefinition(packageDef).user;
  const credentials = createMtlsCredentials();

  userServiceClient = new userProto.UserService(
    process.env.GRPC_USER_SERVICE_URL,
    credentials
  );

  logger.info('gRPC UserService client created with mTLS');
  return userServiceClient;
}

// Promisify gRPC calls
function grpcCall(method, request) {
  return new Promise((resolve, reject) => {
    const client = getUserServiceClient();
    client[method](request, (err, response) => {
      if (err) return reject(err);
      resolve(response);
    });
  });
}

module.exports = { getUserServiceClient, grpcCall };
