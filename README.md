# 📖 Dini Kütüphane

Dualar, sureler, mevlid, ilahiler, kasideler ve salavatlar için **çevrimdışı çalışan** dijital kütüphane.

Bilgisayarda yerel sunucu olarak, telefonda ise **Android APK** veya tarayıcı (PWA) olarak kullanılır.

---

## 📱 Telefonda Kullanım (Öncelikli)

### Android APK indir

**[⬇ DiniKutuphane.apk (v77 — en son sürüm)](https://github.com/ahmetks55/dini-kutuphane/raw/main/apk/DiniKutuphane.apk)**

1. Yukarıdaki bağlantıdan APK'yı telefona indirin.
2. Bilinmeyen kaynaklardan yükleme izni verin (İlk açılışta Android sorar).
3. Yükleyip açın — tüm kitaplık **çevrimdışı** hazır.

> Sürümlü kopya: [`apk/DiniKutuphane-v77.apk`](https://github.com/ahmetks55/dini-kutuphane/raw/main/apk/DiniKutuphane-v77.apk)

### APK sürüm geçmişi

| Sürüm | Tarih | İçerik |
|-------|-------|--------|
| v77 | 26.12.2026 | Diyanet duaları PDF'i 79 dosyaya ayrıldı: Dualar yenilendi (eski docx'ler kaldırıldı), **Merasimler** klasörü eklendi, Vaaz III. bölümle zenginleştirildi, dosya sıralaması iyileştirildi |
| v76 | 17.12.2026 | çıkış onayı Android 16'da görünmüyordu: `onBackPressed` targetSdk 36'da çağrılmıyor → `OnBackPressedCallback` + manifest opt-out eklendi |
| v75 | 17.12.2026 | geri tuşu kök düzeltmesi (WebView history bağımlılığı kaldırıldı), ilahi PDF'leri tek tek bölme |
| v74 | 16.12.2026 | popstate/geri tuşu, offline katman, PIN güvenliği, XSS düzeltmeleri |
| v73 | 08.09.2026 | hızlı klasör/dosya açılışı (ağacın önbelleklenmesi) |

---

## 💻 Bilgisayarda Kullanım

```bat
Kur.bat      → bir kez kurulum (bağımlılıkları yükler)
Baslat.bat   → başlat (tarayıcı otomatik açılır: http://localhost:3000)
```

Aynı Wi-Fi ağındaki telefon/tablet, `Baslat.bat` penceresinde yazan
`http://<bilgisayar-ip>:3000` adresinden bağlanabilir.

---

## 📚 Bölümler

| Bölüm | İçerik |
|-------|--------|
| Dualar | program duası, hatim duası vb. |
| Sureler | aşır, ayet (Arapça + meali) |
| Mevlid | tevhid, veladet, miraç, rihlet bahrları |
| İlahiler | mevlid ilahileri |
| Kasideler | kaside bilgileri ve örnekleri |
| Salavatlar | salâvat-ı şerîfeler |

Dosyalar `.docx`, `.pdf` ve görsel formatında `storage/` klasöründe durur;
arayüzden yüklenebilir, taşınabilir ve silinebilir.

---

## 🔧 Teknik Özellikler

- **PWA** — tarayıcıdan "Ekrana Ekle" ile uygulama gibi çalışır, service worker ile çevrimdışı
- **Android APK** — Capacitor 8 + WebView, native geri tuşu desteği
- **Çevrimdışı katman** — `offline.js` tüm kitaplığı yerel önbelleğe alır (IndexedDB)
- **OCR** — fotoğraflanmış sayfaları metne çevirir (tesseract.js)
- **Opsiyonel PIN koruması** — `DK_PIN` ortam değişkeni ile `/api/*` uçları koruma altına alınır
- **Hız sınırı ve güvenlik başlıkları** — rate limiting, nosniff, SAMEORIGIN

### Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
|----------|------------|----------|
| `PORT` | `3000` | Sunucu portu |
| `DK_PIN` | (kapalı) | Tanımlanırsa API istekleri `x-dk-pin` başlığı ister |

---

## 🗂 Proje Yapısı

```
server.js        — Express sunucu (API + dosya servisi + OCR + PIN/rate-limit)
public/          — Web arayüzü (app.js, offline.js, sw.js, styles.css)
apk/             — Android APK sürümleri
android/         — Capacitor Android projesi
storage/         — Kullanıcı dosyaları (docx/pdf/görsel)
scripts/         — build-offline.mjs (çevrimdışı paket hazırlama)
seed.js          — Örnek içerik yükleyici
```

---

## 🧪 Test

```bash
npm test
```

CI, her push'ta testleri GitHub Actions üzerinde çalıştırır.

---

## 📄 Lisans

Kişisel/kurumsal kullanım için serbest. İçerik hakları ilgili eser sahiplerine aittir.
