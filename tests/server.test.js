/**
 * Sunucu ucu testleri — sunucuyu child process olarak ayaga kaldirir,
 * gercek HTTP istekleriyle dogrular, kapatir. Ek bagimlilik gerektirmez.
 *
 * Calistir: npm test  (node --test tests/)
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const ROOT = path.join(__dirname, "..");
const BASE = "http://127.0.0.1:3999";
const PIN_PORT = 4000;

/** Sunucuyu ayaga kaldir; hazir olana kadar bekle */
function startServer(env = {}, port = 3999) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["server.js"], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port), ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let settled = false;
    const done = (fn, arg) => {
      if (settled) return;
      settled = true;
      fn(arg);
    };
    const timer = setTimeout(
      () => done(reject, new Error("sunucu 15sn icinde baslamadi")),
      15000
    );
    child.stdout.on("data", (buf) => {
      if (String(buf).includes("DINI KUTUPHANE")) {
        clearTimeout(timer);
        done(resolve, child);
      }
    });
    child.stderr.on("data", (buf) => {
      const msg = String(buf);
      if (msg.trim()) console.error("[server stderr]", msg.trim());
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      done(reject, new Error(`sunucu erken kapandi (code=${code})`));
    });
  });
}

let child;

before(async () => {
  child = await startServer({}, 3999);
});

after(() => {
  if (child && !child.killed) child.kill();
});

test("ANA SAYFA: / adresi 200 dondurur ve HTML icerir", async () => {
  const res = await fetch(`${BASE}/`);
  assert.strictEqual(res.status, 200);
  const body = await res.text();
  assert.match(body, /<html/i);
});

test("GUVENLIK BASLIKLARI: nosniff ve SAMEORIGIN mevcut", async () => {
  const res = await fetch(`${BASE}/`);
  assert.strictEqual(res.headers.get("x-content-type-options"), "nosniff");
  assert.strictEqual(res.headers.get("x-frame-options"), "SAMEORIGIN");
});

test("API: /api/tree gecerli JSON ve items dizisi dondurur", async () => {
  const res = await fetch(`${BASE}/api/tree`);
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.ok(Array.isArray(data.items), "tree.items bir dizi olmali");
});

test("API: /api/search yanit verir (200, items dizisi)", async () => {
  const res = await fetch(`${BASE}/api/search?q=dua`);
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.ok(Array.isArray(data.items), "search.items bir dizi olmali");
});

test("APK: /apk/DiniKutuphane.apk indirilebilir (200, >1MB)", async () => {
  const res = await fetch(`${BASE}/apk/DiniKutuphane.apk`, {
    method: "HEAD",
  });
  assert.strictEqual(res.status, 200);
  const len = Number(res.headers.get("content-length") || 0);
  assert.ok(len > 1000000, `APK boyutu 1MB'tan buyuk olmali, got: ${len}`);
});

test("APK: surumlu dosya da mevcut ve ayni boyutta", async () => {
  const a = await fetch(`${BASE}/apk/DiniKutuphane.apk`, { method: "HEAD" });
  const b = await fetch(`${BASE}/apk/DiniKutuphane-v77.apk`, { method: "HEAD" });
  assert.strictEqual(a.status, 200);
  assert.strictEqual(b.status, 200);
  assert.strictEqual(
    a.headers.get("content-length"),
    b.headers.get("content-length"),
    "varsayilan APK v77 ile ayni boyutta olmali"
  );
});

test("GERI TUSU: MainActivity WebView history yerine dknativeback kullanir", () => {
  const src = fs.readFileSync(
    path.join(ROOT, "android/app/src/main/java/com/dinikutuphane/app/MainActivity.java"),
    "utf8"
  );
  /* Yorumlari ayikla: koddaki eski mantik anlatimi testi yaniltmasin. */
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.match(code, /dknativeback/, "dknativeback gonderilmeli");
  assert.ok(!code.includes("goBack()"), "wv.goBack() kullanilmamali (history desenkronu)");
});

test("GERI TUSU: Android 16 yolu OnBackPressedCallback ile acik (targetSdk 36'da onBackPressed cagrilmaz)", () => {
  const src = fs.readFileSync(
    path.join(ROOT, "android/app/src/main/java/com/dinikutuphane/app/MainActivity.java"),
    "utf8"
  );
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.match(
    code,
    /getOnBackPressedDispatcher\(\)\.addCallback/,
    "OnBackPressedCallback kaydi olmali: Android 16'da onBackPressed cagrilmaz, kayitsiz callback'te activity onaysiz kapanir"
  );
  assert.match(code, /OnBackPressedCallback/, "OnBackPressedCallback import/olusturma olmali");
  /* Fallback super.onBackPressed() olamaz: dispatcher callback'i tekrar
     cagirir -> sonsuz dongu. finish() olmali. */
  assert.ok(
    !code.includes("super.onBackPressed()"),
    "fallback super.onBackPressed() olmamali (callback ile sonsuz dongu); finish() kullanilmali"
  );

  const manifest = fs.readFileSync(
    path.join(ROOT, "android/app/src/main/AndroidManifest.xml"),
    "utf8"
  );
  assert.match(
    manifest,
    /android:enableOnBackInvokedCallback="false"/,
    "manifest'te predictive back opt-out olmali (Android 16 targetSdk 36 varsayilani)"
  );
});

test("GERI TUSU: app.js __DKREADY__ bayragini tanimlar", async () => {
  const res = await fetch(`${BASE}/app.js`);
  assert.strictEqual(res.status, 200);
  const body = await res.text();
  assert.match(body, /window\.__DKREADY__\s*=\s*true/);
});

test("ILAHILER: Ayrilmis Ilahiler klasoru en az 100 PDF dondurur", async () => {
  const res = await fetch(
    `${BASE}/api/tree?path=${encodeURIComponent("Ilahiler/Ayrılmış İlahiler")}`
  );
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  const pdfs = (data.items || []).filter((i) => i.type === "file" && i.name.endsWith(".pdf"));
  assert.ok(pdfs.length >= 100, `en az 100 PDF bekleniyordu, got: ${pdfs.length}`);
});

test("DUALAR: Diyanet PDF'inden bolunmus yeni icerik (en az 35 PDF, docx kalmamis)", async () => {
  const res = await fetch(`${BASE}/api/tree?path=Dualar`);
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  const items = data.items || [];
  const pdfs = items.filter((i) => i.type === "file" && i.name.endsWith(".pdf"));
  const docx = items.filter((i) => i.type === "file" && i.name.endsWith(".docx"));
  assert.ok(pdfs.length >= 35, `en az 35 PDF bekleniyordu, got: ${pdfs.length}`);
  assert.strictEqual(docx.length, 0, "eski docx dualar kaldirilmis olmali");
});

test("MERASIMLER: yeni klasor II. Bolum icerigiyle dolu (en az 25 PDF)", async () => {
  const res = await fetch(`${BASE}/api/tree?path=Merasimler`);
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  const pdfs = (data.items || []).filter((i) => i.type === "file" && i.name.endsWith(".pdf"));
  assert.ok(pdfs.length >= 25, `en az 25 PDF bekleniyordu, got: ${pdfs.length}`);
});

test("VAAZ: III. Bolum icerigi PDF olarak eklendi (en az 7 PDF)", async () => {
  const res = await fetch(`${BASE}/api/tree?path=Vaaz`);
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  const pdfs = (data.items || []).filter((i) => i.type === "file" && i.name.endsWith(".pdf"));
  assert.ok(pdfs.length >= 7, `en az 7 PDF bekleniyordu, got: ${pdfs.length}`);
});

test("PWA: /sw.js no-cache basligiyla gelir", async () => {
  const res = await fetch(`${BASE}/sw.js`);
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get("cache-control") || "", /no-cache/);
});

test("PWA: /manifest.json gecerli JSON", async () => {
  const res = await fetch(`${BASE}/manifest.json`);
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.ok(data.name || data.short_name, "manifest ad alanina sahip olmali");
});

test("404: var olmayan API yolu 404 dondurur", async () => {
  const res = await fetch(`${BASE}/api/olmayan-yol`);
  assert.strictEqual(res.status, 404);
});

test("PIN: DK_PIN tanimlaninca korumali uc 401 dondurur", async () => {
  const pinned = await startServer({ DK_PIN: "1234" }, PIN_PORT);
  try {
    const base = `http://127.0.0.1:${PIN_PORT}`;
    const noPin = await fetch(`${base}/api/tree`);
    assert.strictEqual(noPin.status, 401, "PIN'siz istek 401 almali");
    const withPin = await fetch(`${base}/api/tree`, {
      headers: { "x-dk-pin": "1234" },
    });
    assert.strictEqual(withPin.status, 200, "dogru PIN ile 200 almali");
    const wrongPin = await fetch(`${base}/api/tree`, {
      headers: { "x-dk-pin": "9999" },
    });
    assert.strictEqual(wrongPin.status, 401, "yanlis PIN ile 401 almali");
  } finally {
    pinned.kill();
  }
});
