# Gestionale Biblioteca · DevSecOps CI/CD

![Node](https://img.shields.io/badge/Node-24.x-6DA55F?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-5.x-000000?logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Chainguard-4169E1?logo=postgresql&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Compose-v2-2496ED?logo=docker&logoColor=white)
![ESLint](https://img.shields.io/badge/Code%20Style-ESLint-4B32C3?logo=eslint&logoColor=white)
![Gitleaks](https://img.shields.io/badge/Secrets-Gitleaks-black)
![Semgrep](https://img.shields.io/badge/SAST-Semgrep-2F9E44)
![Trivy](https://img.shields.io/badge/SCA%20%26%20Container-Trivy-red)
![OWASP ZAP](https://img.shields.io/badge/DAST-OWASP%20ZAP-00549E)

Gestionale web di biblioteca (Libri, Copie, Prestiti, Tesserati) costruito con Node.js 24, Express 5, EJS e PostgreSQL in Docker Compose. Il repository dimostra la differenza tra una pipeline CI tradizionale priva di controlli di sicurezza e una pipeline DevSecOps con security gate bloccanti, verificata interamente in locale tramite `act` prima del push su GitHub.

---

## 1. Avvio locale

Requisiti: Docker Desktop con Docker Compose v2 (e `act` per eseguire le pipeline GitHub Actions in locale).

```bash
cp .env.example .env
# Imposta valori reali (>= 32 caratteri per SESSION_SECRET) in .env
docker compose up -d --build
# Apri http://localhost:3000/login
```

Stop e reset completo (volume database incluso):

```bash
docker compose down -v
```

Test e linting locali:

```bash
cd app
npm ci
npm run lint
SESSION_SECRET=local-dev-secret-at-least-32-chars npm run test:security
```

Test di integrazione contro PostgreSQL attivo via Compose:

```bash
docker compose run --rm --no-deps -v "$PWD/app/test:/app/test:ro" app node test/test.js
```

---

## 2. Architettura delle due pipeline CI/CD

Il repository sostituisce il vecchio workflow monolitico (`.github/workflows/simple-ci-cd.yml`) con due pipeline distinte in `.github/workflows/`, entrambe configurate con `permissions: contents: read` e compatibili con `act` e GitHub Actions.

### 2.1 Flusso 1: CI Base senza controlli di sicurezza ([ci-basic.yml](.github/workflows/ci-basic.yml))

Rappresenta una pipeline tradizionale centrata solo su qualità sintattica e funzionamento base:

```text
push / PR
  └── lint (ESLint 9)
        └── build-and-test (Docker Compose + node test/test.js)
              └── deploy (Deploy simulato NON protetto)
```

- Non scansiona segreti, dipendenze, codice sorgente, `Dockerfile`, immagini container né endpoint HTTP.
- Un'applicazione vulnerabile supera tutti gli step e raggiunge il job `deploy` con esito verde (`exit 0`).

### 2.2 Flusso 2: Pipeline DevSecOps con Security Gates ([devsecops.yml](.github/workflows/devsecops.yml))

Usa un'architettura **parallel fan-out + deploy gate**: cinque job di sicurezza eseguono in parallelo e alimentano il job finale `deploy` (`needs:` su tutti e cinque). Se anche un solo controllo fallisce, il deploy resta bloccato.

```text
push / PR
  ├── code-quality-and-sec-tests   (ESLint + security.test.js: headers, CSP, Anti-CSRF)
  ├── secret-scan                  (Gitleaks v8.24.2: storia Git completa + file tracciati)
  ├── sast                         (Semgrep 1.190.0: p/javascript, p/nodejs, p/owasp-top-ten + .semgrep.yml)
  ├── trivy-security-scans         (Trivy v0.77.0: SCA npm + SBOM CycloneDX + IaC + Image App & DB)
  └── integration-and-dast         (test.js + security.test.js live + OWASP ZAP Baseline)
        │
        ▼ (tutti e 5 devono restituire exit 0)
  └── deploy (Production Deploy Gate)
```

| Dimensione | `ci-basic.yml` | `devsecops.yml` |
|---|---|---|
| **Lint & Unit Security Tests** | Solo ESLint | ESLint + 6 test di sicurezza TDD (header, rotte, CSRF, conformità CSP dei template) |
| **Secret Scanning** | Assente | Gitleaks `v8.24.2` su storia Git (regole default) e file tracciati ([.gitleaks.toml](.gitleaks.toml)) |
| **SAST** | Assente | Semgrep `1.190.0` (container pinnato) con ruleset OWASP/Node/JS + [.semgrep.yml](.semgrep.yml) |
| **SCA & SBOM** | Assente | Trivy `v0.77.0` su `app/package-lock.json` (`HIGH,CRITICAL`) + export SBOM CycloneDX |
| **IaC / Container Misconfig** | Assente | Trivy `config` su `app/Dockerfile` e `docker-compose.yml` (`HIGH,CRITICAL`) |
| **Container Image Scan** | Assente | Trivy `image` su immagine app e immagine PostgreSQL (`HIGH,CRITICAL`, `--ignore-unfixed`) |
| **DAST** | Assente | OWASP ZAP Baseline (`ghcr.io/zaproxy/zaproxy:stable`) su rete Docker interna ([.zap/rules.tsv](.zap/rules.tsv)) |
| **Deploy Gate** | Aperto dopo test funzionali | Bloccato finché tutti i 5 job di sicurezza non terminano con `exit 0` |

**Scelta Fan-Out vs Fail-Fast:** una catena sequenziale risparmia minuti CI fermandosi al primo fallimento, ma nasconde i problemi successivi fino al fix precedente. Il fan-out parallelo restituisce il quadro completo di tutti gli scanner in un'unica esecuzione mantenendo comunque bloccato il job `deploy`.

---

## 3. Confronto sperimentale Before / After (eseguito in locale con `act`)

I test sono stati eseguiti su macOS Apple Silicon con `act v0.2.99` usando [.actrc](.actrc) (`catthehacker/ubuntu:act-latest` + `--bind`).

### 3.1 Stato "Before" (branch `demo/vulnerable`, codice pre-remediation)

- **`ci-basic.yml` -> PASS (`exit 0`, 1m 42s):** deploy simulato completato nonostante `npm ci` segnalasse 8 vulnerabilità e il container girasse come `root`.
- **`devsecops.yml` -> FAIL (`exit 1`, 1m 15s):** `deploy` bloccato con findings reali su 4 job di sicurezza su 5:
  1. **Gitleaks (`4 leaks`):** credenziali non-placeholder in `.env.example` (righe 3 e 8), fallback hardcoded di `SESSION_SECRET` in `app/app.js:61`, password iniziale in chiaro nel commento di `postgres/03-seed.sql:130`.
  2. **Semgrep (`10 blocking findings`):** `dockerfile.security.missing-user`, `express-missing-csrf-middleware`, `express-hardcoded-session-secret-fallback` e 7 handler inline `onclick`/`onsubmit` in `libri.ejs`, `prestiti.ejs`, `tesserati.ejs`.
  3. **Trivy SCA (`4 CVE: 3 HIGH, 1 CRITICAL`):** `CVE-2026-90711` (`CRITICAL`, IP spoofing in `proxy-addr@2.0.7`), `CVE-2026-111181` (`HIGH`, `body-parser@2.3.0`), `CVE-2026-102276` e `CVE-2026-102278` (`HIGH`, `brace-expansion@2.1.4`).
  4. **Trivy IaC (`1 HIGH`):** `DS-0002` su `app/Dockerfile` (assenza di `USER` non-root).
  5. **Trivy Container Scan:** `40` CVE sull'immagine app (`3 HIGH` su `busybox` Alpine + `37` CVE su `devDependencies` e `npm` bundled) e oltre `30` CVE `HIGH`/`CRITICAL` su `postgres:17.7-alpine` (Alpine + binario Go `usr/local/bin/gosu`).
  6. **OWASP ZAP Baseline (`exit 1`):** `FAIL-NEW: 1` su `Absence of Anti-CSRF Tokens [10202]` rilevato su 3 endpoint (`/`, `/login`, `/login?error=...`).
  7. **Falso positivo nei vecchi test:** `testFailedLogin` in `app/test/security.test.js` passava anche a database spento (`ENOTFOUND db`), perché il redirect d'errore matchava comunque `/login?error=`.

### 3.2 Interventi di remediation applicati (branch `main`)

1. **Protezione Anti-CSRF nativa ([app/middleware/csrf.js](app/middleware/csrf.js)):** Synchronizer Token basato su `crypto.randomBytes(32)` e `crypto.timingSafeEqual` (zero dipendenze aggiuntive), iniettato in tutti i 12 form `POST`. Le richieste `POST` senza token o con token invalido ricevono HTTP `403`.
2. **CSP strict e rimozione JS inline ([app/public/javascripts/app.js](app/public/javascripts/app.js)):** spostati tutti gli script inline e gli handler `onclick`/`onsubmit` dai template EJS a un file esterno caricato con `defer` sotto `script-src 'self'`, eliminando il rischio di attribute injection e ripristinando il funzionamento di modali e ricerca sotto Helmet CSP.
3. **Gestione segreti e igiene log:** rimosso il fallback hardcoded in [app/app.js](app/app.js) (fail-fast in produzione se `SESSION_SECRET` < 32 caratteri, `trust proxy` attivo in produzione), sostituiti i segreti in [.env.example](.env.example) con placeholder `CHANGE_ME_*`, rimossa la password in chiaro da [postgres/03-seed.sql](postgres/03-seed.sql), applicato `maskFiscalCode()` nei log di [app/routes/index.js](app/routes/index.js) e sanitizzazione CRLF in [app/utils/logger.js](app/utils/logger.js).
4. **Test di sicurezza TDD ([app/test/security.test.js](app/test/security.test.js)):** aggiunti test per rigetto CSRF (`403`), conformità CSP su tutti i template EJS e flag `VERIFY_AUTH_DB=1` in CI per distinguere il rifiuto reale delle credenziali da un errore di connessione DB.
5. **Dipendenze npm:** `npm audit fix` ha portato le vulnerabilità da `6` (`3 moderate, 2 high, 1 critical`) a `0`.
6. **Hardening container e Compose:**
   - [app/Dockerfile](app/Dockerfile): build multi-stage su `node:24-trixie-slim` (0 CVE OS, verificata rispetto a `node:24-alpine` con 3 CVE residue su `busybox` e `distroless/nodejs24-debian12` con 8 CVE), `npm ci --omit=dev`, rimozione di `npm`/`npx`/`corepack`/`yarn` nello stage runtime, `USER node`, `HEALTHCHECK` tramite `fetch()` nativo di Node 24 e `CMD ["node", "./bin/www"]`.
   - [docker-compose.yml](docker-compose.yml): immagine database hardened `cgr.dev/chainguard/postgres:latest` (Wolfi OS a 0 CVE, script initdb montati su `/var/lib/postgres/initdb:ro`, `pg_isready -h 127.0.0.1`), `read_only: true`, `tmpfs: [/tmp]`, `cap_drop: [ALL]`, `no-new-privileges:true`, limiti `mem_limit: 512m` e `cpus: 1.0`, disaccoppiamento porta interna `PORT=3000` da `APP_PORT`.

### 3.3 Tabella riepilogativa Before / After

| Controllo / Gate | Before (`demo/vulnerable`) | After (`main`) |
|---|---|---|
| **`ci-basic.yml`** | **PASS** (`exit 0`, deploy non protetto) | **PASS** (`exit 0`, 25s) |
| **ESLint + Security Unit Tests** | PASS (4 test, falso positivo DB) | **PASS** (6/6 test TDD) |
| **Gitleaks `v8.24.2`** | **FAIL** (`4` leak) | **PASS** (`0` leak su 30 commit e file tracciati) |
| **Semgrep `1.190.0`** | **FAIL** (`10` blocking findings) | **PASS** (`0` findings su 29 file) |
| **Trivy SCA (`package-lock.json`)** | **FAIL** (`3 HIGH, 1 CRITICAL`) | **PASS** (`0` CVE) |
| **Trivy SBOM (CycloneDX)** | Generato (`72.983 B`) | **PASS** (`72.983 B`) |
| **Trivy IaC (`Dockerfile`)** | **FAIL** (`DS-0002 HIGH`) | **PASS** (`0` misconfiguration) |
| **Trivy Container App** | **FAIL** (`38 HIGH, 2 CRITICAL`) | **PASS** (`0` CVE) |
| **Trivy Container DB** | **FAIL** (`>30 HIGH/CRITICAL`) | **PASS** (`0` CVE) |
| **Integration + Live Sec + ZAP** | **FAIL** (`10202` Anti-CSRF x 3) | **PASS** (`VERIFY_AUTH_DB=1`, ZAP `FAIL-NEW: 0`, `PASS: 62`) |
| **`Production Deploy Gate`** | **BLOCCATO** (`exit 1`) | **AUTORIZZATO** (`exit 0`, 1m 08s totali) |

---

## 4. Esecuzione locale delle pipeline con `act`

```bash
# Elenca i workflow e i job configurati
act --list

# Esegui la pipeline CI base (senza security gate)
act push -W .github/workflows/ci-basic.yml

# Esegui la pipeline DevSecOps completa
act push -W .github/workflows/devsecops.yml
```

Dopo il primo pull delle immagini puoi aggiungere `--pull=false` per velocizzare le esecuzioni successive.

---

## 5. Limitazioni note e sviluppi futuri

- **DAST non autenticato:** OWASP ZAP Baseline verifica `/login` e i redirect `302`, ma non entra nelle pagine autenticate (`/libri`, `/prestiti`, `/tesserati`). Per estenderlo in produzione serve ZAP Automation Framework con autenticazione form-based.
- **Eccezioni HTTP locali in `.zap/rules.tsv`:** gli alert HSTS (`10035`) e cookie `Secure` (`10011`) sono esclusi in CI perché il container gira su HTTP interno (`http://app:3000`); in produzione la terminazione TLS avviene sul reverse proxy.
- **Hardening ulteriore:** sostituzione di `MemoryStore` con uno store sessioni persistente (Redis/PostgreSQL), separazione RBAC tra `Admin` e `Operatore`, firma delle immagini container (Cosign) e pinning a commit SHA delle GitHub Actions (`actions/checkout`, `actions/setup-node`, `actions/upload-artifact`).
