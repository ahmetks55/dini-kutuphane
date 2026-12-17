/** Bir PDF'in stream'lerini çözüp içerik türüne göre bayt dağılımını raporlar. */
const fs = require("fs");
const zlib = require("zlib");

function analyze(file) {
  const buf = fs.readFileSync(file);
  const s = buf.toString("latin1");
  const re = /stream\r?\n/g;
  let m;
  const chunks = [];
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf("endstream", start);
    if (end < 0) break;
    // stream'den ÖNCEKI dictionary kısmını al
    const dictStart = s.lastIndexOf("<<", m.index);
    const dict = s.slice(dictStart, m.index);
    chunks.push({ dict, raw: buf.slice(start, end) });
    re.lastIndex = end;
  }

  let total = { raw: 0, infl: 0 };
  const kinds = {};
  for (const c of chunks) {
    total.raw += c.raw.length;
    let data = c.raw;
    try {
      if (/FlateDecode/.test(c.dict)) data = zlib.inflateSync(c.raw);
    } catch (_) { /* inflate edilemediyse ham */ }
    total.infl += data.length;

    let kind = "diger";
    const d = data.toString("latin1", 0, Math.min(200, data.length));
    if (d.startsWith("%PDF") || d.startsWith("\x80")) kind = "font-programi";
    else if (/BT\s/.test(d) || d.includes("Tf")) kind = "icerik-strami(metin)";
    else if (d.includes("/Font") || d.includes("FontFile")) kind = "font-dict";
    else if (d.includes("ObjStm")) kind = "object-stream";
    kinds[kind] = (kinds[kind] || 0) + data.length;
  }

  console.log(`\n${file.split(/[\\/]/).pop()}`);
  console.log(`  dosya: ${(buf.length / 1024).toFixed(0)} KB | stream: ${chunks.length} | cozulmus toplam: ${(total.infl / 1024).toFixed(0)} KB`);
  for (const [k, v] of Object.entries(kinds).sort((a, b) => b[1] - a[1])) {
    console.log(`    ${k}: ${(v / 1024).toFixed(0)} KB`);
  }
}

const root = __dirname + "\\..";
analyze(root + "\\storage\\Ilahiler\\Ayrılmış İlahiler\\035-asikiz-muhammede.pdf");
analyze(root + "\\storage\\Ilahiler\\Bölünmüş PDF'ler\\01-Ilahiler.pdf");
