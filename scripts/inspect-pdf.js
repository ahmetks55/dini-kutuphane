/**
 * PDF ayrıştırıcı: sayfa sayısı, metin katmanı ve sayfa başı içerik özeti.
 * Kullanım: node scripts/inspect-pdf.js "<pdf yolu>"
 */
const fs = require("fs");
const path = require("path");
const { PDFDocument } = require("pdf-lib");
const pdfjs = require("pdfjs-dist/legacy/build/pdf.js");

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error("Kullanım: node scripts/inspect-pdf.js <pdf>");
    process.exit(1);
  }
  const buf = fs.readFileSync(file);

  // --- pdf-lib: sayfa sayısı ve boyut ---
  const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
  const pages = doc.getPageCount();
  console.log(`DOSYA: ${path.basename(file)}`);
  console.log(`SAYFA: ${pages}`);
  console.log(`BOYUT: ${(buf.length / 1024 / 1024).toFixed(2)} MB`);

  // --- pdfjs: metin katmanı ---
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf),
    useSystemFonts: true,
    isEvalSupported: false,
    standardFontDataUrl: undefined,
  });
  const pdf = await task.promise;
  let totalChars = 0;
  const samples = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const text = content.items.map((it) => it.str).join("").trim();
    totalChars += text.length;
    if (samples.length < 5 && text.length > 0) {
      samples.push(`  [s${i}] ${text.slice(0, 120).replace(/\s+/g, " ")}`);
    }
  }
  console.log(`METIN KARAKTERI: ${totalChars}`);
  console.log(
    totalChars < 50
      ? "DURUM: Metin katmani YOK — taranmis (goruntu) sayfalar, OCR gerekir"
      : "DURUM: Metin katmani VAR — metin dogrudan cikarilabilir"
  );
  if (samples.length) {
    console.log("ORNEK METINLER:");
    samples.forEach((s) => console.log(s));
  }
  await pdf.destroy();
}

main().catch((e) => {
  console.error("HATA:", e.message);
  process.exit(1);
});
