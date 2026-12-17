/**
 * 01-Ilahiler.pdf ayrıştırıcı
 *
 * - PDF'i sayfa sayfa okur (pdfjs, metin katmanı)
 * - Her sayfayı: baslik / youtube baglantisi / sozler / basili sayfa no olarak ayırır
 * - Sayfa başı büyük harfli ilk satır = yeni ilahi; küçük harfli ilk satır = önceki ilahinin devamı
 * - Her ilahiyi storage'a AYRI PDF olarak böler (pdf-lib sayfa kopyalama)
 * - Ayrıca index.json (başlık, dosya, sayfa aralığı, youtube) üretir
 *
 * Kullanım: node scripts/split-ilahiler.js
 */
const fs = require("fs");
const path = require("path");
const { PDFDocument } = require("pdf-lib");
const pdfjs = require("pdfjs-dist/legacy/build/pdf.js");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "storage", "Ilahiler", "Bölünmüş PDF'ler", "01-Ilahiler.pdf");
const OUT_DIR = path.join(ROOT, "storage", "Ilahiler", "Ayrılmış İlahiler");

const YT_RE = /(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)\/\S+/i;
const PURE_NUM_RE = /^\d{1,4}$/;

/** Türkçe karakterleri ASCII dosya adına çevir (küçük harf, Türkçe'ye duyarlı) */
function slugify(s) {
  const map = {
    ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u",
    Ç: "c", Ğ: "g", İ: "i", Ö: "o", Ş: "s", Ü: "u",
    â: "a", î: "i", û: "u", Â: "a", Î: "i", Û: "u",
  };
  return s
    .replace(/[çğıöşüÇĞİÖŞÜâîûÂÎÛ]/g, (c) => map[c] || c)
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
}

/** Satır tamamen rakam mı (basılı sayfa numarası) */
function isPageNo(line) {
  return PURE_NUM_RE.test(line.trim());
}

/** Satır büyük harfli başlık mı? (Türkçe büyük harf desteği) */
function isTitleLine(line) {
  const t = line.trim();
  if (t.length < 3 || t.length > 80) return false;
  if (!/[A-ZÇĞİÖŞÜÂÎÛ]/.test(t)) return false; // en az bir büyük harf
  const letters = t.replace(/[^A-Za-zÇĞİÖŞÜÂÎÛçğıöşüâîû]/g, "");
  if (!letters) return false;
  const upper = letters.replace(/[^A-ZÇĞİÖŞÜÂÎÛ]/g, "");
  // büyük harf oranı yüksekse başlık
  return upper.length / letters.length >= 0.8;
}

/** Sayfa metnini satırlara böler (Y koordinatına göre) */
function pageRows(items) {
  const rows = new Map();
  for (const it of items) {
    const y = Math.round(it.transform[5]);
    rows.set(y, (rows.get(y) || "") + it.str);
  }
  return [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, t]) => t);
}

async function main() {
  if (!fs.existsSync(SRC)) {
    console.error("Kaynak bulunamadi:", SRC);
    process.exit(1);
  }
  const buf = fs.readFileSync(SRC);
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(buf),
    useSystemFonts: true,
    isEvalSupported: false,
  }).promise;

  // ---- 1) Sayfalari ayrıştır ----
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const raw = pageRows(content.items).map((l) => l.replace(/\s+$/, ""));

    // basili sayfa numaralarini temizle (satir bazinda rakamsa)
    const lines = raw.filter((l) => !isPageNo(l));

    const youtube = (lines.find((l) => YT_RE.test(l)) || "").trim();
    const body = lines.filter((l) => !YT_RE.test(l));

    pages.push({ pageNum: i, first: body[0] || "", body, youtube });
  }

  // ---- 2) Ilahileri grupla (devam sayfalari birlestir) ----
  const items = [];
  for (const p of pages) {
    const isNew =
      items.length === 0 || // ilk sayfa (kapak)
      isTitleLine(p.first); // büyük harfli satırla basliyorsa yeni ilahi
    if (isNew) {
      items.push({
        title: p.first,
        youtube: p.youtube,
        lines: p.body.slice(1),
        startPage: p.pageNum,
        endPage: p.pageNum,
        isCover: p.pageNum === 1 && p.body.length <= 3, // kapak sayfasi
      });
    } else {
      const cur = items[items.length - 1];
      cur.lines.push(...p.body);
      cur.endPage = p.pageNum;
      if (!cur.youtube && p.youtube) cur.youtube = p.youtube;
    }
  }

  const real = items.filter((it) => !it.isCover);
  console.log(`Sayfa: ${pdf.numPages} | Ilahi: ${real.length} | Kapak: ${items.length - real.length}`);
  await pdf.destroy();

  // ---- 3) PDF'leri bol ----
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
  const index = [];
  let copied = 0;

  for (let n = 0; n < real.length; n++) {
    const it = real[n];
    const pageIdx = [];
    for (let p = it.startPage - 1; p <= it.endPage - 1; p++) pageIdx.push(p);

    const newDoc = await PDFDocument.create();
    const copiedPages = await newDoc.copyPages(srcDoc, pageIdx);
    copiedPages.forEach((pg) => newDoc.addPage(pg));

    const seq = String(n + 1).padStart(3, "0");
    const file = `${seq}-${slugify(it.title)}.pdf`;
    fs.writeFileSync(path.join(OUT_DIR, file), await newDoc.save());
    copied++;

    index.push({
      no: n + 1,
      title: it.title,
      file,
      pages: pageIdx.length,
      pageRange: it.startPage === it.endPage ? String(it.startPage) : `${it.startPage}-${it.endPage}`,
      youtube: it.youtube || null,
      lineCount: it.lines.length,
    });
  }

  fs.writeFileSync(path.join(ROOT, "scripts", "ilahiler-index.json"), JSON.stringify(index, null, 2), "utf8");

  // ---- Rapor ----
  const noYt = index.filter((i) => !i.youtube).length;
  const multi = index.filter((i) => i.pages > 1).length;
  console.log(`Bolundu: ${copied} PDF -> ${path.relative(ROOT, OUT_DIR)}`);
  console.log(`Youtube'suz: ${noYt} | Cok sayfalik: ${multi}`);
  console.log("Ornek:");
  index.slice(0, 5).forEach((i) => console.log(`  ${i.no}. ${i.title} [${i.pageRange}] ${i.youtube ? "" : "(link yok)"}`));
}

main().catch((e) => {
  console.error("HATA:", e);
  process.exit(1);
});
