const CACHE = "dini-kutuphane-v73";
const CORE = [
  "./",
  "./index.html",
  "./exit.html",
  "./styles.css?v=73",
  "./offline.js?v=73",
  "./app.js?v=73",
  "./manifest.json",
  "./icon-192.png",
  "./apple-touch-icon.png",
  "./fonts/AmiriQuran-Regular.ttf",
  "./fonts/NotoNaskhArabic-Regular.ttf",
  "/vendor/mammoth/mammoth.browser.min.js",
  "/vendor/pdfjs/pdf.min.js",
  "/vendor/pdfjs/pdf.worker.min.js"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await c.addAll(CORE);
      try {
        const res = await fetch("./api/tree?path=", { cache: "no-store" });
        if (res.ok) await c.put("./api/tree?path=", res);
      } catch (_) {}
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

let precaching = false;

/* Kota dolunca cache.put reddedilir; cevabi bozmamak icin hep sarmala. */
function safePut(cache, req, res) {
  return cache.put(req, res).catch(() => {});
}

async function precacheAll(client, pin) {
  if (precaching) return;
  precaching = true;
  const cache = await caches.open(CACHE);
  /* Sunucu PIN ile korunuyorsa precache fetch'leri de baslik tasinir;
   * x-dk-precache ayrica rate limit icin ayr butce alir. */
  const hd = { "x-dk-precache": "1" };
  if (pin) hd["x-dk-pin"] = pin;
  async function fetchRetry(url) {
    let r = await fetch(url, { headers: hd });
    if (r.status === 429) {
      await new Promise((res) => setTimeout(res, 3000));
      r = await fetch(url, { headers: hd });
    }
    return r;
  }
  const report = (done, total) => {
    if (client) client.postMessage({ type: "PRECACHE_PROGRESS", done, total });
  };
  const files = [];

  try {
    async function walk(rel) {
      const url = "/api/tree?path=" + encodeURIComponent(rel);
      let data;
      const cachedTree = await cache.match(url);
      if (cachedTree) {
        data = await cachedTree.json();
      } else {
        const res = await fetchRetry(url);
        if (res.ok) await safePut(cache, url, res.clone());
        data = await res.clone().json();
      }
      for (const item of data.items || []) {
        const childRel = rel ? rel + "/" + item.name : item.name;
        if (item.type === "folder") await walk(childRel);
        else files.push(childRel);
      }
    }

    report(0, 1);
    await walk("");
    const total = files.length;
    report(0, total);
    if (total === 0) {
      if (client) client.postMessage({ type: "PRECACHE_DONE", total: 0 });
      return;
    }

    let idx = 0;
    let done = 0;
    async function worker() {
      while (idx < total) {
        const rel = files[idx++];
        const ext = rel.split(".").pop().toLowerCase();
        const isText = ext === "txt" || ext === "md";
        const url = (isText ? "/api/read?path=" : "/api/file?path=") + encodeURIComponent(rel);
        try {
          if (!(await cache.match(url))) {
            const r = await fetchRetry(url);
            if (r.ok) await safePut(cache, url, r);
          }
        } catch (_) {}
        done++;
        report(done, total);
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, total) }, () => worker()));
    if (client) client.postMessage({ type: "PRECACHE_DONE", total });
  } finally {
    precaching = false;
  }
}

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "PRECACHE_ALL") {
    e.waitUntil(precacheAll(e.source, e.data.pin || ""));
  }
});

async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const revalidate = fetch(req).then((res) => {
    if (res && res.ok) {
      const copy = res.clone();
      safePut(cache, req, copy);
    }
    return res;
  }).catch(() => null);
  return hit || revalidate;
}

/* /api/* icin network-first: yukleme/duzenleme sonrasi liste bayat
 * donmesin; cevrimdisi olunca on bellekten devam et. Aga2sn'de
 * cevap gelmezse bayat on bellege dus (yavas baglantida bekleme). */
async function networkFirstApi(req) {
  const cache = await caches.open(CACHE);
  try {
    const fetchP = fetch(req);
    const timeoutP = new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2000));
    const res = await Promise.race([fetchP, timeoutP]);
    if (res && res.ok) safePut(cache, req, res.clone());
    return res;
  } catch (_) {
    const hit = await cache.match(req);
    if (hit) return hit;
    return Response.error();
  }
}

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;

  /* &_= cache-buster'lar bilincli taze ister; on bellege yazilmasin
   * (her zaman yeni anahtar olusturup on bellegi sisirirdi). */
  const bust = url.searchParams.has("_");

  if (url.pathname.startsWith("/api/")) {
    e.respondWith(bust ? fetch(e.request).catch(() => Response.error()) : networkFirstApi(e.request));
    return;
  }
  if (bust) return;

  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => safePut(c, "./index.html", copy));
          }
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  e.respondWith(staleWhileRevalidate(e.request));
});
