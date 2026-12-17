/** PDF'in tam metnini sayfa sayfa dosyaya döker (yapı incelemesi için). */
const fs = require("fs");
const pdfjs = require("pdfjs-dist/legacy/build/pdf.js");

async function main() {
  const file = process.argv[2];
  const out = process.argv[3] || "pdf-dump.txt";
  const buf = fs.readFileSync(file);
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(buf),
    useSystemFonts: true,
    isEvalSupported: false,
  }).promise;
  const lines = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    // satırları Y koordinatına göre birleştir
    const rows = new Map();
    for (const it of content.items) {
      const y = Math.round(it.transform[5]);
      rows.set(y, (rows.get(y) || "") + it.str);
    }
    const text = [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, t]) => t).join("\n");
    lines.push(`===== SAYFA ${i} =====\n${text}`);
  }
  fs.writeFileSync(out, lines.join("\n\n"), "utf8");
  console.log(`${pdf.numPages} sayfa -> ${out}`);
  await pdf.destroy();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
