const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const os = require("os");
const http = require("http");
const crypto = require("crypto");
const { Document, Packer, Paragraph, TextRun } = require("docx");
const { PDFDocument } = require("pdf-lib");
const { createWorker, PSM } = require("tesseract.js");

const PORT = process.env.PORT || 3000;
const STORAGE = path.join(__dirname, "storage");
const OCR_CACHE = path.join(__dirname, ".ocr-cache");

if (!fs.existsSync(STORAGE)) fs.mkdirSync(STORAGE, { recursive: true });
if (!fs.existsSync(OCR_CACHE)) fs.mkdirSync(OCR_CACHE, { recursive: true });

const app = express();
/* Render gibi reverse-proxy arkasinda gercek istemci IP'sini gormek icin */
app.set("trust proxy", 1);
app.use(express.json({ limit: "5mb" }));

/* Temel guvenlik basliklari */
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("X-Frame-Options", "SAMEORIGIN");
  res.set("Referrer-Policy", "same-origin");
  next();
});

/* Basit hiz siniri (istek/dakika, IP basina).
 * PIN'DEN ONCE mount edilir: yanlis PIN denemeleri de sinirlansin
 * (aksi halde 401 donen istek limiter'a ulasmaz, kaba kuvvet acik olur). */
const rlHits = new Map();
function rateLimit(req, res, next) {
  const precache = req.get("x-dk-precache") === "1";
  const now = Date.now();
  const key = (req.ip || "unknown") + (precache ? "#p" : "");
  const max = precache ? 2000 : 300;
  let e = rlHits.get(key);
  if (!e || now - e.start > 60000) { e = { start: now, n: 0 }; rlHits.set(key, e); }
  if (rlHits.size > 2000) {
    for (const [k, v] of rlHits) if (now - v.start > 60000) rlHits.delete(k);
  }
  e.n++;
  if (e.n > max) return res.status(429).json({ error: "Cok fazla istek, biraz bekleyin" });
  next();
}
app.use(["/api", "/offline-data"], rateLimit);

/* Basit PIN korumasi: DK_PIN ortam degiskeni tanimlanirsa /api/* ve
 * /offline-data (kitaplik icerigi) istekleri `x-dk-pin` basligi ister;
 * tanimlanmazsa kapali kalir (yerel kullanim). */
const DK_PIN = String(process.env.DK_PIN || "");
function pinMatches(got) {
  const a = Buffer.from(String(got), "utf8");
  const b = Buffer.from(DK_PIN, "utf8");
  if (a.length !== b.length) { crypto.timingSafeEqual(b, b); return false; }
  return crypto.timingSafeEqual(a, b);
}
function pinGuard(req, res, next) {
  if (!DK_PIN) return next();
  if (pinMatches(req.get("x-dk-pin") || "")) return next();
  res.status(401).json({ error: "PIN gerekli", auth: true });
}
app.use(["/api", "/offline-data"], pinGuard);

app.get("/sw.js", (req, res) => {
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.sendFile(path.join(__dirname, "public", "sw.js"));
});

app.use(express.static(path.join(__dirname, "public")));
app.use("/apk", express.static(path.join(__dirname, "apk")));
app.use(
  "/vendor/mammoth/mammoth.browser.min.js",
  express.static(path.join(__dirname, "node_modules", "mammoth", "mammoth.browser.min.js"))
);
app.use(
  "/vendor/pdfjs",
  express.static(path.join(__dirname, "node_modules", "pdfjs-dist", "build"))
);

const MIME = {
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

function resolveSafe(rel) {
  const base = path.resolve(STORAGE);
  const target = path.resolve(base, rel || "");
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error("Gecersiz yol");
  }
  return target;
}

function sanitizeFilename(name, fallback) {
  const cleaned = String(name || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\/\\]+/g, "/")
    .split("/")
    .pop()
    .trim();
  const safe = cleaned.replace(/^\.+/, "");
  if (!safe || safe === "." || safe === "..") return fallback;
  return safe;
}

function compareNames(a, b) {
  return a.name.localeCompare(b.name, "tr", { sensitivity: "base", numeric: true });
}

const TEXT_EXTS = new Set([".txt", ".md"]);

function listTree(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return compareNames(a, b);
  });
  return entries.map((e) => {
    const full = path.join(dir, e.name);
    const st = fs.statSync(full);
    if (e.isDirectory()) {
      return {
        name: e.name,
        type: "folder",
        size: null,
        mtime: st.mtimeMs,
        children: listTree(full),
      };
    }
    const ext = path.extname(e.name).toLowerCase();
    return {
      name: e.name,
      type: "file",
      ext,
      size: st.size,
      mtime: st.mtimeMs,
      category: MIME[ext] || "unknown",
    };
  });
}

app.get("/api/tree", (req, res) => {
  try {
    const target = resolveSafe(req.query.path || "");
    if (!fs.existsSync(target)) return res.status(404).json({ error: "Klasor bulunamadi" });
    const rel = path.relative(STORAGE, target);
    const relSlash = rel === "" ? "" : rel.split(path.sep).join("/");
    const items = listTree(target);
    res.json({ path: relSlash, items });
  } catch (e) {
    console.error(e); res.status(400).json({ error: "Islem basarisiz" });
  }
});

function searchTree(dir, q, out = [], limit = 200) {
  const lower = q.toLowerCase();
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => compareNames(a, b));
  for (const e of entries) {
    if (out.length >= limit) return out;
    const full = path.join(dir, e.name);
    const rel = path.relative(STORAGE, full).split(path.sep).join("/");
    if (e.isDirectory()) {
      if (e.name.toLowerCase().includes(lower)) out.push({ name: e.name, type: "folder", rel });
      searchTree(full, q, out, limit);
    } else {
      const st = fs.statSync(full);
      const ext = path.extname(e.name).toLowerCase();
      const nameMatch = e.name.toLowerCase().includes(lower);
      if (nameMatch) {
        out.push({ name: e.name, type: "file", rel, ext, size: st.size });
      } else if (TEXT_EXTS.has(ext) && st.size < 3 * 1024 * 1024) {
        try {
          const content = fs.readFileSync(full, "utf8");
          const idx = content.toLowerCase().indexOf(lower);
          if (idx >= 0) {
            const start = Math.max(0, idx - 45);
            const snippet = content.slice(start, idx + lower.length + 70).replace(/\s+/g, " ").trim();
            out.push({ name: e.name, type: "file", rel, ext, size: st.size, snippet });
          }
        } catch (_) {}
      }
    }
  }
  return out;
}

app.get("/api/search", (req, res) => {
  try {
    const q = String(req.query.q || "").trim();
    if (!q) return res.json({ items: [] });
    res.json({ items: searchTree(STORAGE, q) });
  } catch (e) {
    console.error(e); res.status(400).json({ error: "Islem basarisiz" });
  }
});

app.post("/api/folder", (req, res) => {
  try {
    const { path: rel, name } = req.body || {};
    if (!name || /[\\/:*?"<>|]/.test(name)) return res.status(400).json({ error: "Gecersiz klasor adi" });
    const target = path.join(resolveSafe(rel || ""), name);
    if (fs.existsSync(target)) return res.status(409).json({ error: "Bu isimde bir klasor zaten var" });
    fs.mkdirSync(target, { recursive: true });
    res.json({ ok: true });
  } catch (e) {
    console.error(e); res.status(400).json({ error: "Islem basarisiz" });
  }
});

app.post("/api/write", (req, res) => {
  try {
    const { path: rel, name, content } = req.body || {};
    if (!name || /[\\/:*?"<>|]/.test(name)) return res.status(400).json({ error: "Gecersiz dosya adi" });
    const fileName = /\.\w+$/.test(name) ? name : name + ".txt";
    const target = path.join(resolveSafe(rel || ""), fileName);
    if (fs.existsSync(target)) return res.status(409).json({ error: "Bu isimde bir dosya zaten var" });
    fs.writeFileSync(target, String(content == null ? "" : content), "utf8");
    res.json({ ok: true, name });
  } catch (e) {
    console.error(e); res.status(400).json({ error: "Islem basarisiz" });
  }
});

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      try {
        cb(null, resolveSafe(req.body.path || ""));
      } catch (e) {
        cb(e);
      }
    },
    filename: (req, file, cb) => {
      try {
        const original = Buffer.from(file.originalname, "latin1").toString("utf8");
        const safe = sanitizeFilename(original, "dosya-" + Date.now());
        const dest = resolveSafe(req.body.path || "");
        if (fs.existsSync(path.join(dest, safe))) {
          return cb(new Error("Bu isimde bir dosya zaten var"));
        }
        cb(null, safe);
      } catch (e) {
        cb(e);
      }
    },
  }),
  limits: { fileSize: 100 * 1024 * 1024 },
});

app.post("/api/upload", (req, res) => {
  upload.single("file")(req, res, (err) => {
    if (err) return res.status(400).json({ error: "Yukleme hatasi: " + err.message });
    if (!req.file) return res.status(400).json({ error: "Dosya secilmedi" });
    res.json({ ok: true, name: req.file.filename });
  });
});

app.post("/api/rename", (req, res) => {
  try {
    const { path: rel, newName } = req.body || {};
    if (!newName || /[\\/:*?"<>|]/.test(newName)) return res.status(400).json({ error: "Gecersiz ad" });
    const oldPath = resolveSafe(rel || "");
    if (!fs.existsSync(oldPath)) return res.status(404).json({ error: "Oge bulunamadi" });
    const newPath = path.join(path.dirname(oldPath), newName);
    if (fs.existsSync(newPath)) return res.status(409).json({ error: "Bu isimde bir oge zaten var" });
    fs.renameSync(oldPath, newPath);
    res.json({ ok: true, name: newName });
  } catch (e) {
    console.error(e); res.status(400).json({ error: "Islem basarisiz" });
  }
});

app.get("/api/read", (req, res) => {
  try {
    const target = resolveSafe(req.query.path || "");
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return res.status(404).json({ error: "Dosya bulunamadi" });
    res.send(fs.readFileSync(target, "utf8"));
  } catch (e) {
    console.error(e); res.status(400).json({ error: "Islem basarisiz" });
  }
});

app.post("/api/update", async (req, res) => {
  try {
    const { path: rel, content, format } = req.body || {};
    const target = resolveSafe(rel || "");
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return res.status(404).json({ error: "Dosya bulunamadi" });
    if (format === "docx") {
      await writeTextDoc(target, String(content == null ? "" : content), "docx");
    } else {
      fs.writeFileSync(target, String(content == null ? "" : content), "utf8");
    }
    res.json({ ok: true });
  } catch (e) {
    console.error(e); res.status(400).json({ error: "Islem basarisiz" });
  }
});

app.delete("/api/item", (req, res) => {
  try {
    const target = resolveSafe(req.query.path || "");
    if (target === STORAGE) return res.status(400).json({ error: "Ana kitaplik silinemez" });
    if (!fs.existsSync(target)) return res.status(404).json({ error: "Bulunamadi" });
    const st = fs.statSync(target);
    if (st.isDirectory()) fs.rmSync(target, { recursive: true, force: true });
    else fs.unlinkSync(target);
    res.json({ ok: true });
  } catch (e) {
    console.error(e); res.status(400).json({ error: "Islem basarisiz" });
  }
});

app.post("/api/move", (req, res) => {
  try {
    const { path: rel, dest } = req.body || {};
    if (!rel) return res.status(400).json({ error: "Kaynak yol gerekli" });
    const src = resolveSafe(rel);
    if (src === STORAGE) return res.status(400).json({ error: "Ana kitaplik tasinamaz" });
    if (!fs.existsSync(src)) return res.status(404).json({ error: "Bulunamadi" });
    const destDir = resolveSafe(dest);
    if (!fs.existsSync(destDir) || !fs.statSync(destDir).isDirectory()) {
      return res.status(400).json({ error: "Hedef klasor bulunamadi" });
    }
    const name = path.basename(src);
    const destFull = path.join(destDir, name);
    if (fs.existsSync(destFull)) return res.status(409).json({ error: "Hedefte ayni isimde bir ogeler zaten var" });
    const st = fs.statSync(src);
    if (st.isDirectory() && destFull.startsWith(src + path.sep)) {
      return res.status(400).json({ error: "Klasor kendi icine tasinamaz" });
    }
    fs.renameSync(src, destFull);
    res.json({ ok: true });
  } catch (e) {
    console.error(e); res.status(400).json({ error: "Islem basarisiz" });
  }
});

app.get("/api/file", (req, res) => {
  try {
    const target = resolveSafe(req.query.path || "");
    if (!fs.existsSync(target)) return res.status(404).send("Dosya bulunamadi");
    const ext = path.extname(target).toLowerCase();
    const type = MIME[ext] || "application/octet-stream";
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", "no-store");
    fs.createReadStream(target).pipe(res);
  } catch (e) {
    console.error(e); res.status(400).send("Islem basarisiz");
  }
});

app.get("/api/download", (req, res) => {
  try {
    const target = resolveSafe(req.query.path || "");
    if (!fs.existsSync(target)) return res.status(404).send("Dosya bulunamadi");
    res.download(target, path.basename(target));
  } catch (e) {
    console.error(e); res.status(400).send("Islem basarisiz");
  }
});

/* ---------------- Belge tarama (OCR) ---------------- */
const SCAN_LANGS = ["tur", "eng", "ara"];
const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const scanUpload = multer({
  storage: multer.memoryStorage(),
  /* 20 dosya x 15MB = 300MB ust siniri (es zamanli isteklerle RAM sisirmesin) */
  limits: { fileSize: 15 * 1024 * 1024, files: 20 },
});

/* OCR es zamanliligi siniri: ayni anda en fazla 2 tesseract worker,
 * kuyrukta en fazla 10 bekleyen istek (bellek sisirmesin). */
let ocrActive = 0;
let ocrWaiting = 0;
const OCR_MAX = 2;
const OCR_QUEUE_MAX = 10;
async function ocrLimited(imagePath, lang) {
  if (ocrActive >= OCR_MAX && ocrWaiting >= OCR_QUEUE_MAX) {
    throw new Error("OCR cok yogun, biraz bekleyin");
  }
  ocrWaiting++;
  try {
    while (ocrActive >= OCR_MAX) await new Promise((r) => setTimeout(r, 250));
  } finally { ocrWaiting--; }
  ocrActive++;
  try { return await ocrText(imagePath, lang); } finally { ocrActive--; }
}

async function imageToPdf(imagePaths, pdfPath) {
  const pdfDoc = await PDFDocument.create();
  const pageW = 595.28;
  const pageH = 841.89;
  const margin = 40;
  const maxW = pageW - margin * 2;
  const maxH = pageH - margin * 2;
  for (const imagePath of imagePaths) {
    const bytes = fs.readFileSync(imagePath);
    const isPng = bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50;
    const isJpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!isPng && !isJpeg) {
      throw new Error("Desteklenmeyen gorsel formati (yalnizca PNG/JPEG): " + path.basename(imagePath));
    }
    const img = isPng ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
    const page = pdfDoc.addPage([pageW, pageH]);
    const scale = Math.min(maxW / img.width, maxH / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    page.drawImage(img, { x: (pageW - w) / 2, y: (pageH - h) / 2, width: w, height: h });
  }
  fs.writeFileSync(pdfPath, await pdfDoc.save());
}

async function ocrText(imagePath, lang) {
  const worker = await createWorker(lang, 1, { cachePath: OCR_CACHE });
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      preserve_interword_spaces: "1",
    });
    const { data } = await worker.recognize(imagePath);
    return data.text;
  } finally {
    await worker.terminate();
  }
}

async function writeTextDoc(target, text, fmt) {
  if (fmt === "txt") {
    fs.writeFileSync(target, text, "utf8");
  } else {
    const paras = text.split(/\r?\n/).map((ln) => {
      const lineText = ln === "" ? "\u00A0" : ln;
      const isRtl = ARABIC_RE.test(lineText);
      const run = isRtl
        ? new TextRun({ text: lineText, font: { name: "Traditional Arabic", hint: "eastAsia" }, size: 24 })
        : new TextRun({ text: lineText, font: { name: "Segoe UI" }, size: 24 });
      return new Paragraph({ children: [run], bidirectional: isRtl, spacing: { after: 160 } });
    });
    fs.writeFileSync(target, await Packer.toBuffer(new Document({ sections: [{ children: paras }] })));
  }
}

function tempImage(file) {
  const ext = path.extname(file.originalname).toLowerCase();
  const tmp = path.join(os.tmpdir(), "dini-scan-" + Date.now() + (ext === ".png" ? ".png" : ".jpg"));
  fs.writeFileSync(tmp, file.buffer);
  return tmp;
}

app.post("/api/scan", scanUpload.array("file", 20), async (req, res) => {
  const tmps = [];
  try {
    const body = req.body || {};
    const { path: rel, name, format, lang, mode, content } = body;
    const fmt = ["pdf", "docx", "txt"].includes(format) ? format : "txt";
    const files = req.files || [];

    if (mode === "preview") {
      if (!files[0]) return res.status(400).json({ error: "Gorsel secilmedi" });
      const ocrLang = SCAN_LANGS.includes(lang) ? lang : "tur";
      const tmp = tempImage(files[0]);
      tmps.push(tmp);
      const text = await ocrLimited(tmp, ocrLang);
      return res.json({ ok: true, text });
    }

    if (!name || !String(name).trim()) return res.status(400).json({ error: "Dosya adi gerekli" });
    const nameStr = String(name);
    if (/[\\/:*?"<>|]/.test(nameStr)) return res.status(400).json({ error: "Gecersiz dosya adi" });
    const baseName = nameStr.replace(/\.(pdf|docx|txt)$/i, "");
    const target = path.join(resolveSafe(rel || ""), baseName + "." + fmt);
    if (fs.existsSync(target)) return res.status(409).json({ error: "Bu isimde bir dosya zaten var" });

    if (fmt === "pdf") {
      if (files.length === 0) return res.status(400).json({ error: "Gorsel secilmedi" });
      for (const f of files) tmps.push(tempImage(f));
      await imageToPdf(tmps, target);
    } else if (content != null && String(content).length > 0) {
      await writeTextDoc(target, String(content), fmt);
    } else {
      if (!files[0]) return res.status(400).json({ error: "Gorsel secilmedi" });
      const ocrLang = SCAN_LANGS.includes(lang) ? lang : "tur";
      const tmp = tempImage(files[0]);
      tmps.push(tmp);
      await writeTextDoc(target, await ocrLimited(tmp, ocrLang), fmt);
    }
    res.json({ ok: true, name: path.basename(target) });
  } catch (e) {
    console.error(e); res.status(400).json({ error: "Islem basarisiz" });
  } finally {
    for (const t of tmps) {
      if (t && fs.existsSync(t)) {
        try { fs.unlinkSync(t); } catch {}
      }
    }
  }
});

/* Body-parser / beklenmeyen hatalar icin JSON cevabi (413 cok buyuk
 * istek gibi durumlar istemciye acik mesajla doner). */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && err.type === "entity.too.large") {
    return res.status(413).json({ error: "Istek cok buyuk (en fazla 5MB)" });
  }
  console.error(err);
  res.status(400).json({ error: "Gecersiz istek" });
});

function lanAddresses() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) out.push(net.address);
    }
  }
  return out;
}

const server = http.createServer(app);
server.listen(PORT, "0.0.0.0", () => {
  console.log("========================================");
  console.log("  DINI KUTUPHANE UYGULAMASI");
  console.log("========================================");
  console.log("  Bu bilgisayarda:  http://localhost:" + PORT);
  lanAddresses().forEach((ip) => {
    console.log("  Telefon/Tablet:   http://" + ip + ":" + PORT);
  });
  console.log("========================================");
});
