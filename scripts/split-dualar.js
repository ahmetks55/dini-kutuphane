/**
 * split-dualar.js — "Diyanet Akademisine Göre Dualar ve Merasimler" PDF'ini
 * kitabın kendi içindekiler tablosuna göre sayfa sayfa ayırır.
 *
 * Metin DEGISTIRILMEZ; yalnızca sayfa aralıkları kopyalanır (pdf-lib).
 *
 *   I. Bölüm  (DUALAR)                    -> storage/Dualar/      (I- öneki)
 *   II. Bölüm dua alt başlıkları           -> storage/Dualar/      (II- öneki)
 *   II. Bölüm merasim/konuşma başlıkları   -> storage/Merasimler/
 *   III. Bölüm (namaz ecri, vaaz)          -> storage/Vaaz/
 *   ÖNSÖZ ve KAYNAKÇA üretilmez (kitap kapağı/ içindekiler gibi).
 *
 * Kullanım: node scripts/split-dualar.js <kaynak.pdf>
 */
const fs = require("fs");
const path = require("path");
const { PDFDocument } = require("pdf-lib");
const pdfjs = require("pdfjs-dist/legacy/build/pdf.js");

const STORAGE = path.join(__dirname, "..", "storage");

/* İçindekiler tablosundan elle aktarılan girişler.
 * num: kitap numarası (null = yapısal başlık), p: kitap sayfası,
 * lvl: içindekiler hiyerarşisi, sec: bölüm (0 = üretilmez). */
const E = (num, title, p, lvl, sec) => ({ num, title, p, lvl, sec });
const ENTRIES = [
  E(null, "ÖNSÖZ", 1, 0, 0),
  E(null, "I. BÖLÜM", 2, 0, 0),
  E(null, "DUALAR", 2, 0, 0),
  // ---- I. BÖLÜM: DUALAR ----
  E("1", "EZAN DUASI", 2, 1, 1),
  E("2", "HATIM DUASI", 2, 1, 1),
  E("2.1", "Arapça Hatim Duası", 2, 2, 1),
  E("2.2", "Türkçe Hatim Duası", 3, 2, 1),
  E("3", "CENAZE DUALARI", 5, 1, 1),
  E("3.1", "Erkek Cenaze Duası", 5, 2, 1),
  E("3.2", "Kadın Cenaze Duası", 5, 2, 1),
  E("3.3", "Erkek Çocuk Cenaze Duası", 5, 2, 1),
  E("3.4", "Kız Çocuk Cenaze Duası", 6, 2, 1),
  E("4", "NİKAH DUASI", 6, 1, 1),
  E("4.1", "Arapça Nikah Duası", 6, 2, 1),
  E("4.2", "Türkçe Nikah Duası", 7, 2, 1),
  E("5", "YEMEK ve İFTAR DUASI", 8, 1, 1),
  E("5.1", "Yemek Duası", 8, 2, 1),
  E("5.1.1", "Arapça Yemek Duası (1)", 8, 3, 1),
  E("5.1.2", "Arapça Yemek Duası (2)", 8, 3, 1),
  E("5.1.3", "Türkçe Yemek Duası (3)", 9, 3, 1),
  E("5.2", "İftar Duası", 9, 2, 1),
  E("6", "HUTBE DUALARI", 10, 1, 1),
  E("6.1", "Birinci Hutbe Duası", 11, 2, 1),
  E("6.2", "İkinci Hutbe Duası", 13, 2, 1),
  E("7", "SABAH NAMAZI TESBİHATI", 15, 1, 1),
  E("8", "YAĞMUR DUASI", 16, 1, 1),
  E("8.1", "Yağmur Duası Hakkında Bilgi", 16, 2, 1),
  E("8.2", "Yağmur Duası", 17, 2, 1),
  E("9", "TÖVBE VE İSTİĞFAR DUASI", 18, 1, 1),
  E("9.1", "Tövbe ve İstiğfar Duası Hakkında Bilgi", 18, 2, 1),
  E("9.2", "Tövbe ve İstiğfar Duası", 20, 2, 1),
  E("10", "SALAT-I MÜNÇİYE", 22, 1, 1),
  E("11", "BAYRAM HUTBESİ", 22, 1, 1),
  E("12", "TELKİN DUASI", 25, 1, 1),
  E("12.1", "Erkek Telkin Duası", 25, 2, 1),
  E("12.2", "Kadın Telkin Duası", 26, 2, 1),
  // ---- II. BÖLÜM: MERASİMLER ----
  E(null, "II. BÖLÜM", 27, 0, 0),
  E(null, "MERASİMLER", 27, 0, 0),
  E("1", "KANDİL GECELERİ", 27, 1, 2),
  E("1.1", "Kadir Gecesi", 27, 2, 2),
  E("1.2", "Mevlid Kandili", 30, 2, 2),
  E("1.3", "Regaip Kandili", 33, 2, 2),
  E("1.4", "Mi'rac Kandili", 34, 2, 2),
  E("1.5", "Berat Kandili", 36, 2, 2),
  E("2", "HİCRİ YILBAŞI VE MUHARREM AYI (AŞURE GÜNÜ)", 37, 1, 2),
  E("2.1", "Hicret", 37, 2, 2),
  E("2.2", "Aşure Günü", 39, 2, 2),
  E("2.3", "Kerbela Olayı", 41, 2, 2),
  E("3", "SÜNNET MERASİMİ", 42, 1, 2),
  E("3.1", "Çocukları Sünnet Ettirmenin Önemi", 42, 2, 2),
  E("3.2", "Sünnet Merasiminde Yapılabilecek Konuşma", 43, 2, 2),
  E("3.3", "Sünnet Merasiminde Dua", 44, 2, 2),
  E("4", "HATM MERASİMİ", 45, 1, 2),
  E("4.1", "Hatim Merasimi Konuşması", 46, 2, 2),
  E("4.2", "Hatim Duası", 53, 2, 2),
  E("4.2.1", "Arapça Dua", 53, 3, 2),
  E("4.2.2", "Türkçe Dua", 54, 3, 2),
  E("5", "CENAZE MERASİMİ", 55, 1, 2),
  E("5.1", "Cenazeyi Evden Uğurlama Merasimi", 55, 2, 2),
  E("5.2", "Camide Cenaze Merasimi", 57, 2, 2),
  E("5.3", "Tezkiye", 58, 2, 2),
  E("5.4", "Cenaze Namazı", 59, 2, 2),
  E("5.5", "Cenaze Duaları", 59, 2, 2),
  E("5.5.1", "Erkek Cenaze Duası", 59, 3, 2),
  E("5.5.2", "Kadın Cenaze Duası", 60, 3, 2),
  E("5.5.3", "Erkek Çocuk Cenaze Duası", 60, 3, 2),
  E("5.5.4", "Kız Çocuk Cenaze Duası", 61, 3, 2),
  E("5.6", "Cenazeyi Musalladan Kabre Götürmek", 63, 2, 2),
  E("5.7", "Cenazeyi Defnetmek", 63, 2, 2),
  E("6", "SÖZ KESME, NİŞAN, NİKAH VE DÜĞÜN MERASİMİ", 65, 1, 2),
  E("6.1", "Söz Kesme Merasimi", 65, 2, 2),
  E("6.1.1", "Söz Kesme Arapça Duası", 65, 3, 2),
  E("6.1.2", "Söz Kesme Türkçe Duası", 66, 3, 2),
  E("6.2", "Nişan Merasimi", 66, 2, 2),
  E("6.3", "Nikah Merasimi", 67, 2, 2),
  E("6.3.1", "Nikah Hakkında Kısa Bilgi", 67, 3, 2),
  E("6.3.2", "Nikah'ın Kıyılışı", 67, 3, 2),
  E("6.3.3", "Arapça Nikah Duası", 70, 3, 2),
  E("6.3.4", "Türkçe Nikah Duası", 71, 3, 2),
  E("6.4", "Düğün Merasimi", 71, 2, 2),
  E("7", "HACI/UMRECİ UĞURLAMA MERASİMİ", 72, 1, 2),
  E("7.1", "Hacı/Umreci Uğurlama Merasimi", 72, 2, 2),
  E("7.2", "Hacı/Umreci Uğurlama Duası", 74, 2, 2),
  E("8", "ASKER UĞURLAMA MERASİMİ", 74, 1, 2),
  E("8.1", "Asker Uğurlama Merasimi", 74, 2, 2),
  E("8.2", "Asker Uğurlama Duası", 76, 2, 2),
  E("9", "MÜESSESE AÇILIŞI MERASİMİ", 77, 1, 2),
  E("9.1", "Müessese Açılışı Merasimi", 77, 2, 2),
  E("9.2", "Müessese Açılışı Duası", 78, 2, 2),
  E("10", "İSİM KOYMA MERASİMİ", 79, 1, 2),
  E("10.1", "İsmin ve İsim Vermenin Önemi", 79, 2, 2),
  E("10.2", "İsim Koyma Merasiminde Yapılabilecek Konuşma", 80, 2, 2),
  E("10.3", "İsim Koyma Merasiminde Yapılabilecek Dua", 81, 2, 2),
  E("11", "İHTİDA MERASİMİ", 82, 1, 2),
  E("11.1", "İhtida Hakkında Bilgi", 82, 2, 2),
  E("11.2", "İhtida Merasimi", 82, 2, 2),
  E("11.3", "İhtida Duası", 84, 2, 2),
  E("12", "MİLLİ GÜNLERDE YAPILACAK HİZMETLER", 85, 1, 2),
  // ---- III. BÖLÜM: NAMAZ ECRLERİ & VAAZ ----
  E(null, "III. BÖLÜM", 85, 0, 0),
  E(null, "BAZI NAMAZLARIN ECİRİ VE CAMİ İÇİ DİN HİTABETİ", 85, 0, 0),
  E("1", "BAZI NAMAZLARIN ECİRİ", 85, 1, 3),
  E("1.1", "Teravih Namazının Ecrası", 85, 2, 3),
  E("1.2", "Tesbih Namazı", 87, 2, 3),
  E("1.3", "Küsüf ve Hüsüf Namazı", 87, 2, 3),
  E("2", "CAMİ İÇİ DİN HİTABETİ", 88, 1, 3),
  E("2.1", "Vaaz", 88, 2, 3),
  E("2.1.1", "Vaaz'ın Tanımı", 88, 3, 3),
  E("2.1.2", "Vaaz'ın Yer ve Zamanı (Vakitleri)", 88, 3, 3),
  E("2.1.3", "Vaaz Hazırlanmasında Dikkat Edilecek Hususlar", 89, 3, 3),
  E("2.1.4", "Vaaz Duası", 93, 3, 3),
  E("2.1.5", "Vaaz Örnekleri", 94, 3, 3),
  E(null, "KAYNAKÇA", 114, 0, 0),
];

const TR_MAP = { "İ": "I", "I": "I", "ı": "I", "Ş": "S", "ş": "S", "Ç": "C", "ç": "C", "Ğ": "G", "ğ": "G", "Ö": "O", "ö": "O", "Ü": "U", "ü": "U" };

/** Karşılaştırma için normalizasyon: büyük harf + ASCII + gereksizler atılır. */
function norm(s) {
  return String(s)
    .toLocaleUpperCase("tr")
    .replace(/[^\x00-\x7F]/g, (c) => TR_MAP[c] || "")
    .replace(/[^A-Z0-9]/g, "");
}

/** Satır bazlı metin çıkarımı (Y koordinatına göre). */
async function extractPages(pdf) {
  const out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const rows = new Map();
    for (const it of content.items) {
      const y = Math.round(it.transform[5]);
      rows.set(y, (rows.get(y) || "") + it.str);
    }
    out.push([...rows.values()].join("\n"));
  }
  return out;
}

/** Başlığın gerçek sayfasını bul (monoton, içindekiler sayfası + tarama). */
function resolveStarts(entries, pageNorm, tocPages, LAST, log) {
  let prev = 1;
  for (const e of entries) {
    const tocPdf = e.p + 6; // kitap sayfası -> PDF sayfası (ÖNSÖZ = s.7)
    const want = norm((e.num ? e.num + " " : "") + e.title);
    const core = norm(e.title);
    const from = Math.max(tocPdf, prev, 7);
    let found = -1;
    let method = "";
    const scan = (needle, lo, hi) => {
      for (let p = lo; p <= hi; p++) if (pageNorm[p - 1].includes(needle)) return p;
      return -1;
    };
    found = scan(want, from, Math.min(from + 6, LAST));
    if (found < 0) { found = scan(want, from, LAST); method = "tarama"; }
    if (found < 0 && core !== want) { found = scan(core, from, LAST); method = "cekirdek"; }
    if (found < 0 && from !== tocPdf) { found = scan(want, Math.max(7, tocPdf - 1), Math.min(LAST, tocPdf + 2)); method = "toc-yakini"; }
    if (found < 0) { found = tocPdf; method = "YOK-TOC"; log.push(`UYARI: "${e.num ?? ""} ${e.title}" metinde bulunamadi, TOC sayfasi kullanildi (s.${tocPdf})`); }
    if (!method) method = found === tocPdf ? "dogru" : "kaydirildi";
    if (found < prev) { log.push(`UYARI: "${e.title}" s.${found} < onceki s.${prev} -> s.${prev} yapildi`); found = prev; }
    e.start = found;
    e.method = method;
    prev = found;
    log.push(`  s.${String(found).padStart(3)} (kitap ${e.p}) [${method}] ${e.num ?? "-"} ${e.title}`);
  }
}

function folderFor(e) {
  if (e.sec === 1) return "Dualar";
  if (e.sec === 2) return /dua/i.test(e.title) ? "Dualar" : "Merasimler";
  if (e.sec === 3) return "Vaaz";
  return null; // sec 0: üretilmez (ÖNSÖZ, KAYNAKÇA, bölüm yapıları)
}

function safeName(s) {
  return s
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

async function main() {
  const src = process.argv[2];
  if (!src) {
    console.error("Kullanım: node scripts/split-dualar.js <pdf>");
    process.exit(1);
  }
  const buf = fs.readFileSync(src);
  const pdfjsDoc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true, isEvalSupported: false }).promise;
  const LAST = pdfjsDoc.numPages;
  console.log(`== split-dualar == ${LAST} sayfa`);
  const pageTexts = await extractPages(pdfjsDoc);
  const pageNorm = pageTexts.map(norm);
  await pdfjsDoc.destroy();

  const log = [];
  resolveStarts(ENTRIES, pageNorm, null, LAST, log);

  // Aralıklar: [start, next.start - 1]; paylaşımlı sayfa kuralları.
  const files = [];
  const covered = new Set();
  for (let i = 0; i < ENTRIES.length; i++) {
    const e = ENTRIES[i];
    const next = ENTRIES[i + 1];
    let end = next ? next.start - 1 : LAST;
    const parent = next && next.lvl > e.lvl;
    const folder = folderFor(e);
    if (!folder) continue; // yapısal / üretilmeyecek
    if (end < e.start) {
      if (parent) continue; // içeriği ilk çocuğa ait
      end = e.start; // yaprak: başlık sayfası ortak -> sayfayı dahil et (1 sayfa örtüşme)
      log.push(`ORTUSME: "${e.title}" s.${e.start} bir sonraki baslikla paylasildi`);
    }
    let base = (e.num ? e.num + " " : "") + e.title;
    if (folder === "Dualar") base = (e.sec === 1 ? "I-" : "II-") + base;
    const name = safeName(base) + ".pdf";
    files.push({ folder, name, from: e.start, to: end, title: e.title });
    for (let p = e.start; p <= end; p++) covered.add(p);
  }

  // Kapsama raporu: üretilmeyen sayfalar (beklenenler: 1-7 ön madde, 120-121 kaynakça).
  const uncovered = [];
  for (let p = 1; p <= LAST; p++) if (!covered.has(p)) uncovered.push(p);
  console.log(`Uretilmeyen sayfalar: ${uncovered.join(", ") || "yok"}`);

  // Benzersizlik kontrolü.
  const seen = new Set();
  for (const f of files) {
    const key = f.folder + "/" + f.name;
    if (seen.has(key)) throw new Error("Dosya adi cakismasi: " + key);
    seen.add(key);
  }

  // Böl.
  const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
  const byFolder = {};
  for (const f of files) (byFolder[f.folder] ||= []).push(f);
  for (const [folder, list] of Object.entries(byFolder)) {
    const dir = path.join(STORAGE, folder);
    fs.mkdirSync(dir, { recursive: true });
    let bytes = 0;
    for (const f of list) {
      const out = await PDFDocument.create();
      const idxs = [];
      for (let p = f.from; p <= f.to; p++) idxs.push(p - 1);
      const pages = await out.copyPages(srcDoc, idxs);
      pages.forEach((pg) => out.addPage(pg));
      const bytesOut = await out.save();
      fs.writeFileSync(path.join(dir, f.name), bytesOut);
      bytes += bytesOut.length;
    }
    console.log(`${folder}: ${list.length} dosya, ${(bytes / 1024 / 1024).toFixed(2)} MB`);
    for (const f of list) console.log(`   ${f.from}-${f.to}  ${f.name}`);
  }
  console.log(`TOPLAM: ${files.length} dosya`);
  console.log(log.join("\n"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
