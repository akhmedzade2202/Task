# Texniki Qərar Yazısı — Auth Gateway + Audit Log

## 1. JWT Alqoritmi: RS256

**Seçim:** RS256 (RSA + SHA-256), simmetrik HS256 əvəzinə.

**Səbəb:** Microservice arxitekturasında hər servis tokeni verify etməlidir. RS256-da yalnız Auth Gateway private keyi bilir; digər servisler yalnız public key ilə verify edir. Bu, secret-i bütün servislər arasında paylaşmaq riskini aradan qaldırır.

---

## 2. Refresh Token Rotation

**Seçim:** Hər refresh-də köhnə token invalidate + yeni token cütü.

**Səbəb:** Refresh token oğurlanarsa, qurban növbəti refresh cəhdini etdikdə sistem anomaliyanı aşkar edir (köhnə token artıq yoxdur). Bu, refresh token-in passiv ömrünü qısa saxlayır.

---

## 3. Rate Limiting: Redis Sliding Window

**Seçim:** `ZADD` + `ZREMRANGEBYSCORE` + `ZCARD` triloqiyası ilə sliding window.

**Səbəb:** Fixed window-da "window kənarı burst" problemi var — istifadəçi bir window-un sonunda 5, növbəti window-un əvvəlində 5 cəhd edə bilər (cəmi 10). Sliding window bunu qarşısını alır. Redis-də saxlanması servis restartından sonra da kilidlənməni qoruyur.

---

## 4. Kafka Idempotency Strategy

**Seçim:** Consumer-side `eventId` yoxlaması + DB `UNIQUE` constraint.

**Səbəb:** Kafka `at-least-once` delivery-ni zəmanət verir. İki qat müdafiə: (1) consumer `existsByEventId` yoxlaması ilə DB sorğusundan əvvəl dublikatı kəsir; (2) race condition halında DB-nin `UNIQUE` constraint-i son qoruma kimi işləyir. `read_committed` isolation level Kafka producerinin idempotent yazışlarını tamamlayır.

---

## 5. mTLS vs API Key

**Seçim:** gRPC üzərindən mutual TLS (mTLS).

**Səbəb:** API key yalnız bir tərəfin autentifikasiyasını təmin edir; mTLS hər iki tərəfi (client + server) autentifika edir. Sertifikat revokasiyası API key rotasiyasına nisbətən daha güclü idarəetmə mexanizmi verir.

---

## 6. Kafka Dead Letter Topic

**Seçim:** `DefaultErrorHandler` + `DeadLetterPublishingRecoverer`, 3 retry / 3 saniyə backoff.

**Səbəb:** JSON parse xətası kimi qeyri-transient xətalar üçün sonsuz retry-dan qaçmaq. DLT-dəki mesajları sonradan monitoring + manual reprocessing üçün saxlamaq.

---

## 7. PostgreSQL JSONB `metadata` sütunu

**Seçim:** Strukturlaşmamış event metadata üçün `JSONB`.

**Səbəb:** Auth eventlərinin metadata strukturu gələcəkdə dəyişə bilər (yeni providerlər, yeni sahələr). JSONB sxema migrasiyas olmadan genişlənməyə imkan verir, eyni zamanda indekslənə bilir.
