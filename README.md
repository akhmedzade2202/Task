# Auth Gateway + Audit Log Microservice

Backend task implementation using Node.js, Express, Spring Boot, PostgreSQL, Redis, Kafka and Docker.

## Overview

This project consists of two services:

### Auth Gateway (Node.js / Express)

- JWT Authentication
- Access Token (15 min)
- Refresh Token (7 days)
- Refresh Token Rotation
- Redis Token Blacklist
- Google OAuth2
- GitHub OAuth2
- Rate Limiting
- Helmet Security
- CORS Protection
- Kafka Event Producer
- gRPC Client Communication

### Audit Service (Spring Boot)

- Kafka Consumer
- PostgreSQL Persistence
- Audit Event Storage
- Idempotent Event Processing
- Flyway Database Migration
- Health Monitoring

---

## Architecture

```
Client
   |
   v
Auth Gateway
   |
   +---- Redis
   |
   +---- Kafka ----> Audit Service ----> PostgreSQL
   |
   +---- gRPC ----> Internal Services
```

---

## Implemented Features

### Authentication

- JWT Access Token
- JWT Refresh Token
- RS256 Signing
- Refresh Token Rotation
- Logout Support
- Token Blacklisting

### OAuth2

- Google OAuth2 Login
- GitHub OAuth2 Login
- State Parameter Validation (CSRF Protection)

### Rate Limiting

- Redis Sliding Window Strategy
- Login Protection
- Temporary Account Locking

### Audit Logging

Supported events:

- LOGIN_SUCCESS
- LOGIN_FAILED
- LOGOUT
- TOKEN_REFRESH
- ACCOUNT_LOCKED

Events are delivered through Kafka and stored in PostgreSQL.

### Security

- Helmet
- CORS Configuration
- Environment Validation
- Dockerized Deployment

---

## Technology Stack

### Auth Gateway

- Node.js
- Express
- Redis
- KafkaJS
- JWT
- Passport OAuth

### Audit Service

- Java 21
- Spring Boot
- Spring Kafka
- Spring Data JPA
- PostgreSQL
- Flyway

### Infrastructure

- Docker
- Docker Compose
- Kafka
- Redis
- PostgreSQL

---

## Local Setup

### Clone Repository

```bash
git clone <repository-url>
cd auth-microservices
```

### Configure Environment

Create:

```bash
.env
```

or use:

```bash
.env.example
```

### Start Services

```bash
docker compose up --build
```

---

## Service Ports

| Service | Port |
|----------|--------|
| Auth Gateway | 3000 |
| Audit Service | 8081 |
| PostgreSQL | 5432 |
| Redis | 6379 |
| Kafka | 9092 |

---

## API Endpoints

### Authentication

#### Login

```http
POST /auth/login
```

#### Refresh Token

```http
POST /auth/refresh
```

#### Logout

```http
POST /auth/logout
```

#### Health Check

```http
GET /auth/health
```

---

## Testing

Run tests:

### Auth Gateway

```bash
npm test
```

### Audit Service

```bash
mvn test
```

Current test coverage:

```text
70%+
```

---

## Environment Variables

Example variables:

```env
POSTGRES_DB=auditdb
POSTGRES_USER=audit
POSTGRES_PASSWORD=********

REDIS_PASSWORD=********

JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=7d

GOOGLE_CLIENT_ID=*****
GOOGLE_CLIENT_SECRET=*****

GITHUB_CLIENT_ID=*****
GITHUB_CLIENT_SECRET=*****
```

---

## Notes

- Docker Compose is provided for local development.
- OAuth credentials in local development may use placeholder values.
- Kafka topics are automatically created during startup.
- PostgreSQL schema is managed through Flyway migrations.
- Test coverage exceeds the required 70%.

---

## Technical Decisions

Detailed design decisions are available in:

```text
DECISIONS.md
```

---

## Author

Amrah Ahmadzada
