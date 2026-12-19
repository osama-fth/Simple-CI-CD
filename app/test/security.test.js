'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');
const app = require('../app');

let server;
let port;

function request(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body,
        });
      });
    });
    req.on('error', reject);
    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

function collectEjsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectEjsFiles(fullPath));
    } else if (entry.name.endsWith('.ejs')) {
      results.push(fullPath);
    }
  }
  return results;
}

function extractCookieHeader(setCookieHeaders) {
  if (!Array.isArray(setCookieHeaders) || setCookieHeaders.length === 0) {
    return '';
  }
  return setCookieHeaders.map(c => c.split(';')[0]).join('; ');
}

function extractCsrfToken(html) {
  const match = html.match(/name="_csrf"\s+value="([^"]+)"/i)
    || html.match(/value="([^"]+)"\s+name="_csrf"/i);
  return match ? match[1] : null;
}

// TEST 1: Verifica Header di Sicurezza HTTP (Helmet, CSP strict, Anti-Fingerprinting)
async function testSecurityHeaders() {
  const res = await request({
    hostname: '127.0.0.1',
    port,
    path: '/favicon.ico',
    method: 'GET',
  });

  assert.strictEqual(
    res.headers['x-powered-by'],
    undefined,
    'Vulnerabilità: X-Powered-By ancora esposto nei response headers',
  );

  const csp = res.headers['content-security-policy'];
  assert.ok(csp, 'Mancanza header Content-Security-Policy');
  assert.ok(csp.includes("default-src 'self'"), 'CSP non include default-src self');
  assert.ok(!csp.includes('unsafe-inline'), 'CSP non deve consentire unsafe-inline');

  assert.strictEqual(
    res.headers['x-content-type-options'],
    'nosniff',
    'Mancanza o valore errato di X-Content-Type-Options',
  );

  console.log('✅ TEST SICUREZZA 1: Security Headers HTTP (Helmet & CSP strict) OK');
}

// TEST 2: Verifica Protezione Rotte e Reindirizzamento a /login
async function testRouteProtection() {
  for (const protectedPath of ['/', '/prestiti', '/libri', '/tesserati']) {
    const res = await request({
      hostname: '127.0.0.1',
      port,
      path: protectedPath,
      method: 'GET',
    });
    assert.strictEqual(res.statusCode, 302, `${protectedPath} deve reindirizzare con 302`);
    assert.strictEqual(res.headers.location, '/login', `${protectedPath} deve reindirizzare a /login`);
  }

  console.log('✅ TEST SICUREZZA 2: Protezione Accesso Operatori (302 -> /login) OK');
}

// TEST 3: Accessibilità Pagina Login e presenza token Anti-CSRF
async function testLoginPageAndCsrfToken() {
  const resLogin = await request({
    hostname: '127.0.0.1',
    port,
    path: '/login',
    method: 'GET',
  });
  assert.strictEqual(resLogin.statusCode, 200, 'Pagina /login deve rispondere 200');
  assert.ok(resLogin.body.includes('Gestionale Biblioteca'), 'Pagina /login non contiene il titolo');
  assert.ok(resLogin.body.includes('Accesso Operatori'), 'Pagina /login non specifica target operatori');

  const csrfToken = extractCsrfToken(resLogin.body);
  assert.ok(csrfToken && csrfToken.length >= 32, 'Form /login privo di token Anti-CSRF valido');

  const cookie = extractCookieHeader(resLogin.headers['set-cookie']);
  assert.ok(cookie.includes('connect.sid='), 'GET /login deve inizializzare la sessione per il token CSRF');

  console.log('✅ TEST SICUREZZA 3: Pagina Login Operatori e token Anti-CSRF presenti OK');
  return { csrfToken, cookie };
}

// TEST 4: Rigetto richieste POST prive di token CSRF o con token errato (403)
async function testCsrfRejection(cookie) {
  const postNoToken = 'username=utenteInesistente&password=passwordErrata';
  const resMissing = await request(
    {
      hostname: '127.0.0.1',
      port,
      path: '/login',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postNoToken),
        Cookie: cookie,
      },
    },
    postNoToken,
  );
  assert.strictEqual(resMissing.statusCode, 403, 'POST /login senza token CSRF deve restituire 403');

  const postBadToken = 'username=utenteInesistente&password=passwordErrata&_csrf=invalid-token-value';
  const resInvalid = await request(
    {
      hostname: '127.0.0.1',
      port,
      path: '/login',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postBadToken),
        Cookie: cookie,
      },
    },
    postBadToken,
  );
  assert.strictEqual(resInvalid.statusCode, 403, 'POST /login con token CSRF errato deve restituire 403');

  console.log('✅ TEST SICUREZZA 4: Protezione Anti-CSRF blocca POST senza/con token errato (403) OK');
}

// TEST 5: Rifiuto Credenziali Errate con CSRF valido (distingue errore DB da errore auth)
async function testFailedLoginWithValidCsrf(csrfToken, cookie) {
  const postData = `username=utenteInesistente&password=passwordErrata&_csrf=${encodeURIComponent(csrfToken)}`;
  const resLoginFail = await request(
    {
      hostname: '127.0.0.1',
      port,
      path: '/login',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData),
        Cookie: cookie,
      },
    },
    postData,
  );

  assert.strictEqual(resLoginFail.statusCode, 302, 'Login con CSRF valido deve raggiungere il gestore auth (302)');
  const location = resLoginFail.headers.location || '';
  assert.ok(location.startsWith('/login?error='), 'Login fallito deve reindirizzare con parametro error');

  if (process.env.VERIFY_AUTH_DB === '1') {
    assert.ok(
      !location.includes('Servizio+temporaneamente+non+disponibile'),
      `Falso positivo: errore DB invece di rifiuto credenziali (${location})`,
    );
    assert.ok(
      decodeURIComponent(location).includes('Identificativo o password non validi'),
      `Messaggio di rifiuto credenziali inatteso: ${location}`,
    );
  }

  console.log('✅ TEST SICUREZZA 5: Validazione CSRF + rifiuto credenziali su /login OK');
}

// TEST 6: Conformità CSP dei template EJS (zero script/event handler inline)
function testTemplatesCspCompliance() {
  const viewsDir = path.resolve(__dirname, '../views');
  const ejsFiles = collectEjsFiles(viewsDir);
  assert.ok(ejsFiles.length > 0, 'Nessun template EJS trovato');

  for (const file of ejsFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(viewsDir, file);
    assert.ok(
      !/\son(click|submit|change|input|load)\s*=/i.test(content),
      `Handler inline vietato dalla CSP trovato in ${rel}`,
    );
    assert.ok(
      !/<script\s*>/i.test(content),
      `Blocco <script> inline vietato dalla CSP trovato in ${rel}`,
    );
  }

  console.log(`✅ TEST SICUREZZA 6: Conformità CSP su ${ejsFiles.length} template EJS (0 script/handler inline) OK`);
}

async function runSecurityTests() {
  server = app.listen(0, '127.0.0.1', async () => {
    port = server.address().port;
    try {
      await testSecurityHeaders();
      await testRouteProtection();
      const { csrfToken, cookie } = await testLoginPageAndCsrfToken();
      await testCsrfRejection(cookie);
      await testFailedLoginWithValidCsrf(csrfToken, cookie);
      testTemplatesCspCompliance();
      console.log('🎉 Tutti i test di sicurezza e autenticazione completati con successo!');
      server.close(() => process.exit(0));
    } catch (err) {
      console.error('❌ TEST DI SICUREZZA FALLITO:', err.message);
      server.close(() => process.exit(1));
    }
  });
}

runSecurityTests();
