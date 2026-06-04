# Auth Gateway + Audit Log Microservices

Monolit tətbiqin microservice arxitekturasına keçidi üçün iki kritik servis.

## Arxitektura

```
┌─────────────────────────────────────────────────────────────────────┐
│                          Client (Browser/App)                        │
└──────────────────────────────┬──────────────────────────────────────┘
                               │ HTTPS
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                       Auth Gateway (Node.js)                         │
│                                                                       │
│  POST /auth/login     ──► Redis (rate limit + blacklist)             │
│  POST /auth/refresh   ──► Redis (refresh token store + rotation)     │
│  POST /auth/logout    ──► Redis (token blacklist)                    │
│  GET  /auth/google    ──► Google OAuth2 (CSRF state in Redis)        │
│  GET  /auth/github    ──► GitHub OAuth2 (CSRF state in Redis)        │
│                                                                       │
│  Internal calls       ──► User Service (gRPC + mTLS)                │
│  Auth events          ──► Kafka (auth.events topic)                  │
└──────────┬────────────────────────────────────┬─────────────────────┘
           │ gRPC/mTLS                          │ Kafka (produce)
           ▼                                    ▼
┌──────────────────────┐          ┌─────────────────────────────────────┐
│   User Service       │          │        Audit Service (Spring Boot)   │
│   (internal gRPC)    │          │                                       │
└──────────────────────┘          │  Kafka Consumer (idempotent)         │
                                  │  ──► PostgreSQL (audit_logs)         │
                                  │  GET /audit/logs?userId=&eventType=  │
                                  └─────────────────────────────────────┘
```

## Tez Başlamaq

### Tələblər
- Docker 24+ və Docker Compose v2
- OpenSSL (sertifikat yaratmaq üçün)

### 1. Repo klonla

```bash
git clone https://github.com/your-org/auth-microservices.git
cd auth-microservices
```

### 2. Environment dəyişənlərini qur

```bash
cp .env.example .env
# .env faylını redaktə et — bütün boş dəyərləri doldur
```

### 3. JWT açarlarını yarat

```bash
mkdir -p auth-gateway/keys
openssl genrsa -out auth-gateway/keys/private.pem 2048
openssl rsa -in auth-gateway/keys/private.pem -pubout -out auth-gateway/keys/public.pem
```

### 4. mTLS sertifikatlarını yarat

```bash
chmod +x scripts/gen-certs.sh
./scripts/gen-certs.sh
```

### 5. Bütün servisləri qaldır

```bash
docker compose up --build
```

Servisler hazır olduqda:
- Auth Gateway: http://localhost:3000
- Audit Service: http://localhost:8080
- Kafka UI (əgər əlavə edirsənsə): http://localhost:8081

---

## API Dokumentasiyası

### Auth Gateway

#### `POST /auth/login`
Email/şifrə ilə giriş. 5 uğursuz cəhddən sonra 15 dəqiqəlik kilidlənmə.

```bash
curl -X POST http://localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@example.com","password":"secret"}'
```

**Cavab (200):**
```json
{
  "accessToken": "eyJhbGciOiJSUzI1...",
  "refreshToken": "eyJhbGciOiJSUzI1..."
}
```

#### `POST /auth/refresh`
Köhnə refresh token ilə yeni token cütü al. **Köhnə refresh token dərhal invalidate edilir (rotation).**

```bash
curl -X POST http://localhost:3000/auth/refresh \
  -H 'Content-Type: application/json' \
  -d '{"refreshToken":"eyJhbGciOiJSUzI1..."}'
```

#### `POST /auth/logout`
Cari session-ı bitir. Access token blacklist-ə əlavə edilir.

```bash
curl -X POST http://localhost:3000/auth/logout \
  -H 'Authorization: Bearer <access_token>'
```

#### `POST /auth/logout-all`
Bütün aktiv session-ları bitir.

#### `GET /auth/me`
Cari istifadəçi məlumatlarını al.

```bash
curl http://localhost:3000/auth/me \
  -H 'Authorization: Bearer <access_token>'
```

#### `GET /auth/google` / `GET /auth/github`
OAuth2 redirect. CSRF state Redis-də saxlanılır.

---

### Audit Service

#### `GET /audit/logs`

```bash
# Bütün loglar
curl "http://localhost:8080/audit/logs?page=0&size=20"

# Filtrlərlə
curl "http://localhost:8080/audit/logs?userId=user-abc&eventType=LOGIN_FAILED&from=2024-01-01T00:00:00Z"
```

**Event Tipləri:** `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT`, `TOKEN_REFRESH`, `ACCOUNT_LOCKED`

#### `GET /audit/logs/user/{userId}`

```bash
curl "http://localhost:8080/audit/logs/user/user-abc"
```

---

## Testlər

### Auth Gateway (Node.js)

```bash
cd auth-gateway
npm install
npm test                    # bütün testlər + coverage
npm run test:unit           # yalnız unit testlər
npm run test:integration    # yalnız inteqrasiya testləri
```

### Audit Service (Java)

```bash
cd audit-service
mvn test                    # testlər + JaCoCo coverage
mvn verify                  # coverage threshold yoxlaması (%70 min)
```

---

## Dizayn Qərarları

### JWT — RS256 vs HS256
RS256 seçildi: Asimmetrik kriptoqrafiya sayəsində digər servisler public key ilə tokeni verify edə bilir, secret paylaşmadan. Bu microservice arxitekturasında kritikdir.

### Refresh Token Rotation
Hər `/auth/refresh` çağırışında köhnə refresh token Redis-dən silinir, yeni token verilir. Token oğurlanması halında, qanuni istifadəçinin növbəti refresh cəhdi oğurlanmış tokenin istifadəsini üzə çıxarır.

### Redis Sliding Window Rate Limiting
Sorted Set + ZREMRANGEBYSCORE istifadə edildi. Fixed window-dan fərqli olaraq, window-un kənarında burst imkanı yoxdur. Redis-də saxlanıldığı üçün servis restartından sonra da qalır.

### Kafka Idempotency
Consumer tərəfində `eventId` bazası ilə yoxlama + PostgreSQL-də `UNIQUE` constraint kombinasiyası exactly-once effekti verir. `read_committed` isolation level producerin idempotent yazışlarını dəstəkləyir.

### mTLS
Servislərarası kommunikasiyada mutual TLS: hər iki tərəf sertifikatını təqdim edir. Man-in-the-middle hücumlarına qarşı qorunma.

---

## Təhlükəsizlik Qeydləri

- Bütün JWT tokenlar RS256 ilə imzalanır
- Heç bir secret `.env.example`-dən kənarda mövcud deyil
- `helmet.js` HTTP header-larını qoruyur
- CORS yalnız `ALLOWED_ORIGINS`-dəki origin-lərə icazə verir
- OAuth2-də CSRF qoruması üçün `state` parametri Redis-də saxlanılır
- gRPC çağırışlarında mTLS
- Redis-də şifrə authentication

---

## .gitignore

```
.env
auth-gateway/keys/private.pem
certs/*.key
certs/*.crt
certs/*.pem
node_modules/
target/
*.log
coverage/
```
