const state = {
  path: "",
  items: [],
  uploadPath: "",
  scanPath: "",
  scanFile: null,
  scanOcrFile: null,
  scanTextReady: false,
  scanFiles: [],
  moveItem: null,
  moveRel: "",
};

const MAIN_CATS = ["Dualar", "Sureler", "Mevlid", "Ilahiler", "Kasideler", "Salavatlar"];
const CAT_ICONS = { Dualar: "🤲", Sureler: "📖", Mevlid: "🕌", Ilahiler: "📄", Kasideler: "📜", Salavatlar: "🕌" };

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function joinPath(base, name) {
  return base ? base + "/" + name : name;
}

function iconFor(item) {
  if (item.type === "folder") return "📁";
  const ext = (item.ext || "").toLowerCase();
  if (ext === ".docx" || ext === ".doc") return "📄";
  if (ext === ".pdf") return "📕";
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"].includes(ext)) return "🖼️";
  return "📝";
}

function fmtSize(bytes) {
  if (bytes == null) return "";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function toast(msg, type) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.toggle("error", type === "error");
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), 2400);
}

/* ---------------- Category menu (hamburger) ---------------- */
function postPrecache(reg) {
  if (!reg || !reg.active) return;
  let pin = null;
  try { pin = localStorage.getItem("dk-pin"); } catch (_) {}
  reg.active.postMessage({ type: "PRECACHE_ALL", pin: pin || "" });
}
function triggerPrecache() {
  if (window.__OFFLINE__) { toast("Bu surumde kitaplik APK icinde; onbellege gerek yok", "error"); return; }
  if (!("serviceWorker" in navigator)) { toast("Service worker desteklenmiyor", "error"); return; }
  if (!confirm("Tum kitaplik dosyalari indirilip cevrimdisi icin onbellege alinacak.\nBu islem veri kullanabilir ve biraz surebilir. Devam edilsin mi?")) return;
  try { localStorage.setItem("dk-precache-optin", "1"); } catch (_) {}
  navigator.serviceWorker.ready.then(postPrecache);
}

function renderCategories() {
  const menu = document.getElementById("catMenu");
  menu.innerHTML = "";
  const pc = document.createElement("button");
  pc.className = "cat-menu-item precache-item";
  pc.id = "precacheBtn";
  pc.textContent = "⬇ Tümünü Önbelleğe Al";
  pc.onclick = () => { closeCatMenu(); triggerPrecache(); };
  menu.appendChild(pc);
  const chips = [{ name: "", label: "🏠 Ana Kitaplik" }, ...MAIN_CATS.map((c) => ({ name: c, label: (CAT_ICONS[c] || "📁") + " " + c }))];
  chips.forEach((ch) => {
    const b = document.createElement("button");
    b.className = "cat-menu-item" + (state.path === ch.name ? " active" : "");
    b.textContent = ch.label;
    b.onclick = () => { closeCatMenu(); go(ch.name); };
    menu.appendChild(b);
  });
  (state.items || []).forEach((it) => {
    if (it.type === "folder" && !MAIN_CATS.includes(it.name)) {
      const b = document.createElement("button");
      b.className = "cat-menu-item";
      b.textContent = "📁 " + it.name;
      b.onclick = () => { closeCatMenu(); go(it.name); };
      menu.appendChild(b);
    }
  });
}

function toggleCatMenu() {
  const menu = document.getElementById("catMenu");
  menu.hidden = !menu.hidden;
  if (!menu.hidden) renderCategories();
}
function closeCatMenu() {
  document.getElementById("catMenu").hidden = true;
}

/* ---------------- Breadcrumb ---------------- */
function renderBreadcrumb() {
  const el = document.getElementById("breadcrumb");
  el.innerHTML = "";
  if (!state.path) return;
  const parts = state.path.split("/");
  /* Kullanici klasor adlari dogrudan textContent ile yazilir; inline
   * onclick string interpolation'i (XSS) yerine DOM dinleyicisi kullanilir. */
  const home = document.createElement("a");
  home.textContent = "🏠 Ana Kitaplik";
  home.addEventListener("click", goHome);
  el.appendChild(home);
  let acc = "";
  parts.forEach((p, i) => {
    acc = acc ? acc + "/" + p : p;
    el.appendChild(document.createTextNode(" "));
    const sep = document.createElement("span");
    sep.className = "sep";
    sep.textContent = "›";
    el.appendChild(sep);
    el.appendChild(document.createTextNode(" "));
    if (i === parts.length - 1) {
      const span = document.createElement("span");
      const strong = document.createElement("strong");
      strong.textContent = p;
      span.appendChild(strong);
      el.appendChild(span);
    } else {
      const a = document.createElement("a");
      a.textContent = p;
      const target = acc;
      a.addEventListener("click", () => openFolder(target));
      el.appendChild(a);
    }
  });
}

/* ---------------- Load & render ---------------- */
async function load() {
  renderCategories();
  renderBreadcrumb();
  const grid = document.getElementById("grid");
  grid.innerHTML = '<p class="empty">Yukleniyor...</p>';
  try {
    const res = await dapi("/api/tree?path=" + encodeURIComponent(state.path));
    if (!res.ok) throw new Error();
    const data = await res.json();
    state.items = data.items;
    renderGrid();
    renderCategories();
    if (pendingOpenFile) {
      const pf = pendingOpenFile;
      pendingOpenFile = null;
      const f = (state.items || []).find((i) => i.type === "file" && i.name === pf);
      if (f) openFile(f, joinPath(state.path, f.name));
    }
  } catch (e) {
    grid.innerHTML = '<p class="empty">Klasor okunamadi. Sunucu calisiyor mu kontrol edin.</p>';
  }
}

function renderGrid() {
  const grid = document.getElementById("grid");
  document.getElementById("folderTitle").textContent = state.path ? state.path.split("/").pop() : "Ana Kitaplik";

  if (!state.path) {
    document.getElementById("itemCount").textContent = state.items.length + " ogeler";
    renderHome();
    return;
  }

  document.getElementById("itemCount").textContent = state.items.length + " ogeler";
  if (state.items.length === 0) {
    grid.innerHTML = '<p class="empty">Bu klasorde hicbir sey yok.<br>Yukaridan "Klasor" veya "Yukle" butonu ile ekleyebilirsiniz.</p>';
    return;
  }

  grid.className = "grid";
  grid.innerHTML = "";
  state.items.forEach((it) => {
    grid.appendChild(makeItem(it));
  });
}

function renderHome() {
  const grid = document.getElementById("grid");
  grid.className = "grid";
  grid.innerHTML = "";

  const fillCount = (el, prefix, found) => {
    if (found && found.children) {
      el.textContent = found.children.filter((c) => c.type === "file").length + " dosya";
      return;
    }
    if (window.__OFFLINE__ && window.offlineCountFiles) {
      window.offlineCountFiles(prefix).then((n) => { el.textContent = n + " dosya"; }).catch(() => {});
    }
  };

  const topLevel = state.items;
  MAIN_CATS.forEach((cat) => {
    const found = topLevel.find((f) => f.name === cat && f.type === "folder");
    const card = document.createElement("div");
    card.className = "home-card";
    card.innerHTML = `<div class="ic">${CAT_ICONS[cat] || "📁"}</div><div class="nm">${cat}</div><div class="ct">hesaplanıyor…</div>`;
    card.onclick = () => { go(cat); };
    grid.appendChild(card);
    fillCount(card.querySelector(".ct"), cat, found);
  });

  topLevel.forEach((it) => {
    if (it.type === "folder" && !MAIN_CATS.includes(it.name)) {
      const card = document.createElement("div");
      card.className = "home-card";
      card.innerHTML = `<div class="ic">📁</div><div class="nm">${esc(it.name)}</div><div class="ct">hesaplanıyor…</div>`;
      card.onclick = () => { go(it.name); };
      grid.appendChild(card);
      fillCount(card.querySelector(".ct"), it.name, it);
    }
  });

  topLevel.forEach((it) => {
    if (it.type === "file") grid.appendChild(makeItem(it));
  });

  if (grid.children.length === 0) {
    grid.innerHTML = '<p class="empty">Ana kitaplik bos.</p>';
  }
}

function makeItem(it) {
  const div = document.createElement("div");
  div.className = "item" + (it.type === "folder" ? " folder" : "");
  const rel = joinPath(state.path, it.name);

  const more = document.createElement("button");
  more.className = "more";
  more.textContent = "⋮";
  more.title = "Islemler";
  more.onclick = (e) => {
    e.stopPropagation();
    if (activeMenu && activeMenu._btn === more) closeItemMenu();
    else openItemMenu(it, rel, more);
  };

  const thumb = document.createElement("div");
  thumb.className = "thumb";
  thumb.textContent = iconFor(it);
  thumb.onclick = () => (it.type === "folder" ? openFolder(rel) : openFile(it, rel));

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.onclick = () => (it.type === "folder" ? openFolder(rel) : openFile(it, rel));
  const sub = it.type === "folder" ? "Klasor" : fmtSize(it.size);
  meta.innerHTML = `<div class="nm">${esc(it.name)}</div><div class="sz">${sub}</div>`;

  div.appendChild(more);
  div.appendChild(thumb);
  div.appendChild(meta);
  return div;
}

/* ---------------- Item menu (3 nokta) ---------------- */
let activeMenu = null;

function closeItemMenu() {
  if (activeMenu) {
    activeMenu.remove();
    activeMenu = null;
  }
}

function openItemMenu(it, rel, anchor) {
  closeItemMenu();
  const menu = document.createElement("div");
  menu.className = "item-menu";

  const isEditable = it.type === "file" && /\.(txt|md|docx)$/i.test(it.name);

  const adlandir = document.createElement("button");
  adlandir.className = "menu-item";
  adlandir.textContent = "✏️ Yeniden Adlandır";
  adlandir.onclick = (e) => {
    e.stopPropagation();
    closeItemMenu();
    openRename(it, rel);
  };
  menu.appendChild(adlandir);

  if (isEditable) {
    const duzenle = document.createElement("button");
    duzenle.className = "menu-item";
    duzenle.textContent = "📝 Düzenle";
    duzenle.onclick = (e) => {
      e.stopPropagation();
      closeItemMenu();
      openEdit(it, rel);
    };
    menu.appendChild(duzenle);
  }

  const tasi = document.createElement("button");
  tasi.className = "menu-item";
  tasi.textContent = "📦 Tasi";
  tasi.onclick = (e) => {
    e.stopPropagation();
    closeItemMenu();
    openMoveModal(it, rel);
  };
  menu.appendChild(tasi);

  const sil = document.createElement("button");
  sil.className = "menu-item danger";
  sil.textContent = "🗑 Sil";
  sil.onclick = (e) => {
    e.stopPropagation();
    closeItemMenu();
    deleteItem(it, rel);
  };
  menu.appendChild(sil);

  document.body.appendChild(menu);
  menu._btn = anchor;
  activeMenu = menu;
  const r = anchor.getBoundingClientRect();
  menu.style.position = "fixed";
  menu.style.top = r.bottom + 6 + "px";
  menu.style.left = Math.min(r.left, window.innerWidth - menu.offsetWidth - 8) + "px";
}

/* ---------------- Rename ---------------- */
let renameRel = "";
function openRename(it, rel) {
  renameRel = rel;
  document.getElementById("renameInput").value = it.name;
  document.getElementById("renameModal").hidden = false;
  document.getElementById("renameInput").focus();
  document.getElementById("renameInput").select();
}
function closeRename() { document.getElementById("renameModal").hidden = true; }

async function doRename() {
  const newName = document.getElementById("renameInput").value.trim();
  if (!newName) { toast("Yeni ad gerekli", "error"); return; }
  const res = await dapi("/api/rename", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: renameRel, newName }),
  });
  if (res.ok) { toast("Yeniden adlandirildi"); closeRename(); load(); }
  else {
    const data = await res.json().catch(() => ({}));
    toast(data.error || "Yeniden adlandirilamadi", "error");
  }
}

/* ---------------- Edit (metin dosyalari) ---------------- */
let editRel = "";
function editFresh(rel) { return "/api/file?path=" + encodeURIComponent(rel) + "&_=" + Date.now(); }
function invalidateFileCache(rel) {
  if (window.__OFFLINE__) return Promise.resolve();
  const urls = ["/api/file?path=" + encodeURIComponent(rel), "/api/read?path=" + encodeURIComponent(rel)];
  if (!("caches" in window)) return Promise.resolve();
  return caches.keys().then((keys) =>
    Promise.all(keys.map((name) =>
      caches.open(name).then((c) => Promise.all(urls.map((u) => c.delete(u))))
    ))
  ).catch(() => {});
}
function openEdit(it, rel) {
  editRel = rel;
  document.getElementById("editTitle").textContent = "Düzenle: " + it.name;
  const ta = document.getElementById("editContent");
  ta.value = "Yukleniyor...";
  document.getElementById("editModal").hidden = false;
  if (/\.docx$/i.test(it.name)) {
    dapi(editFresh(rel))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
      .then((buf) => mammoth.convertToHtml({ arrayBuffer: buf }))
      .then((res) => {
        const tmp = document.createElement("div");
        tmp.innerHTML = res.value;
        tmp.querySelectorAll("br").forEach((b) => b.replaceWith(document.createTextNode("\n")));
        tmp.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, tr, div").forEach((el) => {
          el.appendChild(document.createTextNode("\n"));
        });
        ta.value = tmp.textContent || "";
      })
      .catch(() => {
        ta.value = "";
        toast("Icerik okunamadi", "error");
      });
  } else {
    dapi("/api/read?path=" + encodeURIComponent(rel) + "&_=" + Date.now())
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((t) => { ta.value = t; })
      .catch(() => {
        ta.value = "";
        toast("Icerik okunamadi", "error");
      });
  }
}
function closeEdit() { document.getElementById("editModal").hidden = true; }

async function doEdit() {
  const content = document.getElementById("editContent").value;
  const isDocx = /\.docx$/i.test(editRel);
  const res = await dapi("/api/update", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: editRel, content, format: isDocx ? "docx" : undefined }),
  });
  if (res.ok) {
    await invalidateFileCache(editRel);
    toast("Kaydedildi");
    closeEdit();
    if (viewingRel === editRel) openFile(viewingItem, editRel);
  }
  else {
    const data = await res.json().catch(() => ({}));
    toast(data.error || "Kaydedilemedi", "error");
  }
}

/* ---------------- Move item ---------------- */
function openMoveModal(it, rel) {
  state.moveItem = it;
  state.moveRel = rel;
  const folderSelect = document.getElementById("moveFolder");
  folderSelect.innerHTML = '<option value="">Yukleniyor...</option>';
  document.getElementById("moveTarget").textContent = rel;
  document.getElementById("moveModal").hidden = false;
  loadFolderOptions();
}

function collectFolders(items, acc, prefix) {
  items.forEach((f) => {
    if (f.type === "folder") {
      const rel = prefix ? prefix + "/" + f.name : f.name;
      acc.push({ name: rel, label: (prefix ? prefix.replace(/\//g, " › ") + " › " : "") + f.name });
      if (f.children) collectFolders(f.children, acc, rel);
    }
  });
  return acc;
}

async function loadFolderOptions() {
  const select = document.getElementById("moveFolder");
  try {
    let opts;
    if (window.__OFFLINE__ && window.offlineFolders) {
      opts = [{ name: "", label: "🏠 Ana Kitaplik" }, ...(await window.offlineFolders())];
    } else {
      const res = await dapi("/api/tree?path=");
      const data = await res.json().catch(() => ({}));
      opts = [{ name: "", label: "🏠 Ana Kitaplik" }, ...collectFolders(data.items || [], [], "")];
    }
    const cur = state.moveRel.split("/").slice(0, -1).join("/");
    select.innerHTML = "";
    opts.forEach((o) => {
      const option = document.createElement("option");
      option.value = o.name;
      option.textContent = o.label;
      if (o.name === cur) option.selected = true;
      select.appendChild(option);
    });
  } catch (e) {
    select.innerHTML = '<option value="">Klasorler yuklenemedi</option>';
  }
}

function closeMoveModal() { document.getElementById("moveModal").hidden = true; }

async function doMove() {
  const dest = document.getElementById("moveFolder").value;
  if (!state.moveItem) return;
  const res = await dapi("/api/move", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: state.moveRel, dest }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) { toast("Tasindi: " + state.moveItem.name); closeMoveModal(); load(); }
  else toast(data.error || "Tasinamadi", "error");
}

/* ---------------- Navigation ---------------- */
let suppressNextHash = false;
/* Kendi yaptigimiz hash gezinmelerinden gelen popstate'i yut.
 * Chrome 103+ (ve Android WebView) location.hash degisiminde de popstate
 * tetikler; bu da handleBackButton'i sahte "geri tusu" gibi calistirip
 * kategori tikkinda cikis onayi, dosya tikkinda viewer'in aninda
 * kapanmasina yol acardi. popstate hashchange'den ONCE gelir; sayac
 * popstate'te tuketilir, hashchange normal isini yapar. */
let selfNavPending = 0;
/* Son islenen hash: popstate'te "URL degismedi mi?" (kocken geri tusu)
 * diye karsilastirmak icin. hashchange sonunda guncellenir. */
let lastSeenHash = location.hash;
function setHash(h) {
  const target = "#" + h;
  if (location.hash === target) return; /* ayni hash = olay yok, sayac sarmaz */
  selfNavPending++;
  location.hash = h;
}
/* Hash yolu segment segment kodlanir/cozulur; `#`, `%`, `:f=` gibi
 * karakterler hash'i bozmaz. Eski (kodlanmamis) hash'ler de geriye
 * donuk acilir. */
function encHash(s) { return String(s).split("/").map(encodeURIComponent).join("/"); }
function decHash(s) {
  try { return String(s).split("/").map(decodeURIComponent).join("/"); }
  catch (_) { return String(s); }
}
/* Derin baglantida dosya, liste hazir olmadan acilmaya calisirsa
 * load() tamamlaninca acilmak uzere bekletilir. */
let pendingOpenFile = null;
function go(p) {
  /* Kok yolu her seferinde "" olarak normalize et ("//" uretmemek icin). */
  if (p === "/" || p === "#/") p = "";
  if (window.__OFFLINE__) {
    const clean = p ? String(p).replace(/^\/+/, "") : "";
    state.path = clean;
    suppressNextHash = true;
    try { history.pushState({ dk: 1 }, "", "#/" + encHash(clean)); } catch (_) {}
    load();
    return;
  }
  const h = p ? "/" + encHash(p) : "/";
  if (location.hash === "#" + h) {
    state.path = p;
    load();
  } else {
    setHash(h);
  }
}
function openFolder(rel) { go(rel); }
function goHome() { go(""); }
/* ---------------- Back button (Android) ---------------- */
function isAnyModalOpen() {
  const ids = ["viewerModal","videoModal","webModal","renameModal","editModal",
    "moveModal","searchModal","scanModal","cropModal","newTextModal","uploadModal"];
  return ids.some(id => {
    const el = document.getElementById(id);
    return el && !el.hidden;
  });
}
function closeTopModal() {
  if (!document.getElementById("viewerModal").hidden) { closeViewer(); return true; }
  if (!document.getElementById("videoModal").hidden) { closeVideo(); return true; }
  if (!document.getElementById("webModal").hidden) { closeWeb(); return true; }
  if (!document.getElementById("renameModal").hidden) { closeRename(); return true; }
  if (!document.getElementById("editModal").hidden) { closeEdit(); return true; }
  if (!document.getElementById("moveModal").hidden) { closeMoveModal(); return true; }
  if (!document.getElementById("searchModal").hidden) { closeSearch(); return true; }
  if (!document.getElementById("scanModal").hidden) { closeScan(); return true; }
  if (!document.getElementById("cropModal").hidden) { closeCrop(); return true; }
  if (!document.getElementById("newTextModal").hidden) { closeNewText(); return true; }
  if (!document.getElementById("uploadModal").hidden) { closeUpload(); return true; }
  return false;
}
function getParentPath(p) {
  if (!p) return "";
  const parts = p.replace(/^\//, "").split("/");
  parts.pop();
  return parts.join("/");
}

function handleBackButton() {
  if (closeTopModal()) return;
  if (state.path && state.path !== "/") {
    go(getParentPath(state.path));
    return;
  }
  if (!confirm("Uygulamadan çıkmak istediğinize emin misiniz?")) return;
  if (window.dkBridge) { try { window.dkBridge.exit(); } catch (_) {} return; }
  try { window.close(); } catch (_) {}
  setTimeout(() => { window.location.replace("exit.html"); }, 120);
}
window.addEventListener("popstate", (e) => {
  /* Kendi hash gezinmemizden gelen popstate: geri tusu gibi isleme. */
  if (selfNavPending > 0) { selfNavPending--; return; }
  /* Gercek ileri/geri gezinmede popstate, hashchange'den ONCE gelir ve
   * state.path henuz tazedir. Cevrimici modda:
   *  - Kokta iki kez "kok" ise (guard girkisinden geri, "#/" -> "") ve
   *    hedef guard degilse: koke gelindi, cikis onayi goster.
   *  - Diger her durumda: sadece acik modal kapatilir; yol ve liste
   *    guncellemesini hashchange yapar (forward'da eski kok yoldan
   *    sahte "cikis onayi" cikmasin diye).
   * Offline modda hashchange suppressNextHash ile bastirildigi icin yol
   * isi handleBackButton uzerinden yapilmaya devam eder. */
  if (window.__OFFLINE__) { handleBackButton(); return; }
  const rootish = (h) => !h || h === "#" || h === "#/";
  if (rootish(location.hash) && rootish(lastSeenHash) && !(e.state && e.state.guard)) {
    handleBackButton();
    return;
  }
  closeTopModal();
});
window.addEventListener("dknativeback", handleBackButton);
document.addEventListener("backbutton", handleBackButton, false);
window.addEventListener("hashchange", () => {
  /* popstate hic gelmeyen tarayicilarda (Firefox) sayac bayatlamasin;
   * Chrome'da popstate zaten once gelip sayaci tuketmistir. */
  setTimeout(() => { selfNavPending = 0; }, 0);
  if (window.__OFFLINE__ && suppressNextHash) { suppressNextHash = false; return; }
  lastSeenHash = location.hash;
  const raw = location.hash.replace(/^#/, "");  const [pathPart, filePart] = raw.split(":f=");
  state.path = decHash(pathPart.replace(/^\//, ""));
  if (filePart !== undefined) {
    const fname = decHash(filePart);
    if (document.getElementById("viewerModal").hidden) {
      const f = (state.items || []).find((i) => i.type === "file" && i.name === fname);
      if (f) openFile(f, joinPath(state.path, f.name));
      else { pendingOpenFile = fname; load(); } /* liste bayat/iksiz: tazele ve tekrar dene */
    }
  } else {
    pendingOpenFile = null;
    closeViewer();
    load();
  }
});
function exitApp() {
  if (!confirm("Uygulamadan çıkmak istediğinize emin misiniz?")) return;
  if (window.dkBridge) { try { window.dkBridge.exit(); } catch (_) {} return; }
  try { window.close(); } catch (e) {}
  setTimeout(() => { window.location.replace("exit.html"); }, 120);
}

function appDownloadUrl() {
  return "https://dini-kutuphane.onrender.com/apk/DiniKutuphane-" + APP_VERSION + ".apk";
}

/* ---------------- Share ---------------- */
async function shareApp() {
  const apk = appDownloadUrl();
  const title = "Dini Kütüphane";
  const text = "Dini Kütüphane - Dualar, Sureler, Mevlid, Ilahiler, Kasideler ve Salavatlar\n\u0130ndirme: " + apk;
  if (navigator.share) {
    try { await navigator.share({ title, text, url: apk }); return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  const nativeShare = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share;
  if (nativeShare) {
    try {
      await nativeShare.share({ title, text, url: apk, dialogTitle: "Dini Kütüphane'yi paylaş" });
      return;
    } catch (e) {
      if (e && e.name === "UserCanceledError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast("Bağlantı kopyalandı");
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast("Bağlantı kopyalandı"); } catch (e2) {}
    ta.remove();
  }
}

async function deleteItem(it, rel) {
  if (!confirm(`"${it.name}" silinsin mi?\nBu islem geri alinamaz.`)) return;
  const res = await dapi("/api/item?path=" + encodeURIComponent(rel), { method: "DELETE" });
  if (res.ok) { toast("Silindi: " + it.name); load(); }
  else toast("Silme hatasi", "error");
}

/* ---------------- Folders ---------------- */
function promptNewFolder() {
  const name = prompt("Yeni klasor adi:");
  if (!name || !name.trim()) return;
  createFolder(name.trim());
}

async function createFolder(name) {
  const res = await dapi("/api/folder", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: state.path, name }),
  });
  if (res.ok) { toast("Klasor olusturuldu: " + name); load(); }
  else {
    const data = await res.json().catch(() => ({}));
    toast(data.error || "Klasor olusturulamadi", "error");
  }
}

/* ---------------- Upload menu (Yükle dropdown) ---------------- */
function toggleUploadMenu() {
  const menu = document.getElementById("uploadMenu");
  menu.hidden = !menu.hidden;
}
function closeUploadMenu() {
  document.getElementById("uploadMenu").hidden = true;
}

/* ---------------- Upload ---------------- */
function openUpload() {
  state.uploadPath = state.path;
  document.getElementById("uploadTarget").textContent = state.path ? state.path.split("/").join(" › ") : "Ana Kitaplik";
  document.getElementById("fileInput").value = "";
  document.getElementById("uploadModal").hidden = false;
}
function closeUpload() { document.getElementById("uploadModal").hidden = true; }

async function uploadFiles() {
  const input = document.getElementById("fileInput");
  const files = Array.from(input.files || []);
  if (files.length === 0) { toast("Dosya secilmedi", "error"); return; }
  let ok = 0;
  for (const f of files) {
    const fd = new FormData();
    fd.append("path", state.uploadPath);
    fd.append("file", f);
    const res = await dapi("/api/upload", { method: "POST", body: fd });
    if (res.ok) ok++;
  }
  toast(ok + "/" + files.length + " dosya yuklendi");
  closeUpload();
  load();
}

/* ---------------- New text file ---------------- */
function openNewText() {
  document.getElementById("newTextTarget").textContent = state.path ? state.path.split("/").join(" › ") : "Ana Kitaplik";
  document.getElementById("newTextName").value = "";
  document.getElementById("newTextContent").value = "";
  document.getElementById("newTextModal").hidden = false;
  document.getElementById("newTextName").focus();
}
function closeNewText() { document.getElementById("newTextModal").hidden = true; }

async function saveNewText() {
  const nameEl = document.getElementById("newTextName");
  const name = nameEl.value.trim();
  if (!name) { toast("Dosya adi gerekli", "error"); nameEl.focus(); return; }
  const content = document.getElementById("newTextContent").value;
  const res = await dapi("/api/write", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: state.path, name, content }),
  });
  if (res.ok) { toast("Kaydedildi: " + name + ".txt"); closeNewText(); load(); }
  else {
    const data = await res.json().catch(() => ({}));
    toast(data.error || "Kaydedilemedi", "error");
  }
}

/* ---------------- Scan (camera + OCR) ---------------- */
function openScan() {
  state.scanPath = state.path;
  state.scanFile = null;
  state.scanOcrFile = null;
  state.scanTextReady = false;
  state.scanFiles = [];
  document.getElementById("scanTarget").textContent = state.path ? state.path.split("/").join(" › ") : "Ana Kitaplik";
  const d = new Date();
  const stamp = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0") + "-" + String(d.getHours()).padStart(2, "0") + String(d.getMinutes()).padStart(2, "0");
  document.getElementById("scanName").value = "Tarama-" + stamp;
  const stack = document.getElementById("scanStack");
  stack.innerHTML = "";
  stack.hidden = true;
  document.getElementById("scanInput").value = "";
  document.querySelector('input[name="sfmt"][value="docx"]').checked = true;
  document.getElementById("scanProgress").hidden = true;
  document.getElementById("scanSaveBtn").disabled = false;
  document.getElementById("scanOcrBtn").disabled = false;
  const ta = document.getElementById("scanText");
  ta.value = "";
  ta.hidden = true;
  toggleScanFormat();
  document.getElementById("scanModal").hidden = false;
}
function closeScan() { document.getElementById("scanModal").hidden = true; }

function toggleScanFormat() {
  const fmt = document.querySelector('input[name="sfmt"]:checked').value;
  const needsOcr = fmt === "docx" || fmt === "txt";
  document.getElementById("scanLangRow").style.display = needsOcr ? "" : "none";
  document.getElementById("scanOcrHint").hidden = !needsOcr;
  document.getElementById("scanOcrBtn").hidden = !needsOcr;
  const ta = document.getElementById("scanText");
  if (!needsOcr) {
    state.scanTextReady = false;
    ta.hidden = true;
  } else if (state.scanTextReady) {
    ta.hidden = false;
  }
}

async function runScanOcr() {
  if (!state.scanFile) { toast("Once kamera ile gorsel cekin", "error"); return; }
  const lang = document.getElementById("scanLang").value;
  const btn = document.getElementById("scanOcrBtn");
  const prog = document.getElementById("scanProgress");
  btn.disabled = true;
  prog.hidden = false;
  prog.textContent = "Belge taranıyor (OCR), ilk kullanimda dil verisi indirilir...";
  try {
    const fd = new FormData();
    fd.append("path", state.scanPath);
    fd.append("format", "txt");
    fd.append("lang", lang);
    fd.append("mode", "preview");
    const ocrSrc = state.scanOcrFile || state.scanFile;
    const ocrImg = await asPdfImage(ocrSrc);
    const ocrName = ocrImg === ocrSrc
      ? String(ocrSrc.name || "tarama.jpg")
      : String(ocrSrc.name || "tarama").replace(/\.\w+$/, "") + ".png";
    fd.append("file", ocrImg, ocrName);
    const res = await dapi("/api/scan", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      state.scanTextReady = true;
      const ta = document.getElementById("scanText");
      const prev = ta.value.trim();
      const add = (data.text || "").trim();
      ta.value = prev ? prev + "\n\n" + add : add;
      ta.hidden = false;
      prog.textContent = "Metin tanindi ve alttakine eklendi. Baska sayfa icin tekrar cekip onizleyin, sonra Kaydet'e basin.";
    } else {
      toast(data.error || "Tarama basarisiz", "error");
      prog.hidden = true;
    }
  } catch (e) {
    toast(e && /Gorsel/.test(e.message || "") ? e.message : "Baglanti hatasi", "error");
    prog.hidden = true;
  } finally {
    btn.disabled = false;
    prog.hidden = prog.textContent === "Belge taranıyor (OCR), ilk kullanimda dil verisi indirilir..." ? true : prog.hidden;
  }
}

async function saveScan() {
  const fmt = document.querySelector('input[name="sfmt"]:checked').value;
  const name = document.getElementById("scanName").value.trim();
  if (!name) { toast("Dosya adi gerekli", "error"); return; }
  const btn = document.getElementById("scanSaveBtn");
  const prog = document.getElementById("scanProgress");
  btn.disabled = true;
  try {
    let res;
    if (fmt === "pdf") {
      if (state.scanFiles.length === 0) { toast("Once kamera ile gorsel cekin", "error"); return; }
      const fd = new FormData();
      fd.append("path", state.scanPath);
      fd.append("name", name);
      fd.append("format", "pdf");
      for (const f of state.scanFiles) {
        const img = await asPdfImage(f);
        const base = String(f.name || "sayfa").replace(/\.\w+$/, "");
        fd.append("file", img, img === f ? (f.name || "sayfa") : base + ".png");
      }
      prog.hidden = false;
      prog.textContent = "PDF olusturuluyor (" + state.scanFiles.length + " sayfa)...";
      res = await dapi("/api/scan", { method: "POST", body: fd });
    } else {
      if (!state.scanTextReady) { toast("Once Tara (Onizleme) butonuna basin", "error"); return; }
      const text = document.getElementById("scanText").value;
      prog.hidden = false;
      prog.textContent = "Kaydediliyor...";
      res = await dapi("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: state.scanPath, name, format: fmt, content: text }),
      });
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) { toast("Kaydedildi: " + (data.name || name)); closeScan(); load(); }
    else toast(data.error || "Kayit basarisiz", "error");
  } catch (e) {
    toast(e && /Gorsel/.test(e.message || "") ? e.message : "Baglanti hatasi", "error");
  } finally {
    btn.disabled = false;
    prog.hidden = true;
  }
}

/* ---------------- Search ---------------- */
let searchTimer = null;

function openSearch() {
  document.getElementById("searchInput").value = "";
  document.getElementById("searchResults").innerHTML = "";
  document.getElementById("searchModal").hidden = false;
  setTimeout(() => document.getElementById("searchInput").focus(), 50);
}
function closeSearch() { document.getElementById("searchModal").hidden = true; }

function onSearchInput() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 250);
}

async function runSearch() {
  const q = document.getElementById("searchInput").value.trim();
  const box = document.getElementById("searchResults");
  if (!q) { box.innerHTML = ""; return; }
  box.innerHTML = '<p class="search-loading">Araniyor...</p>';
  try {
    const res = await dapi("/api/search?q=" + encodeURIComponent(q));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { box.innerHTML = '<p class="empty">Arama yapilamadi.</p>'; return; }
    const items = data.items || [];
    if (items.length === 0) {
      box.innerHTML = '<p class="empty">Sonuc bulunamadi.</p>';
      return;
    }
    box.innerHTML = "";
    items.slice(0, 50).forEach((it) => {
      const row = document.createElement("button");
      row.className = "search-result";
      const parent = it.rel.split("/").slice(0, -1).join("/");
      row.innerHTML = `<span class="sr-icon">${it.type === "folder" ? "📁" : iconFor(it)}</span>
        <span class="sr-main"><span class="sr-name">${esc(it.name)}</span>
        <span class="sr-path">${esc(parent || "Ana Kitaplik")}</span>${it.snippet ? `<span class="sr-snippet">…${esc(it.snippet)}…</span>` : ""}</span>`;
      row.onclick = () => {
        closeSearch();
        if (it.type === "folder") openFolder(it.rel);
        else openFile(it, it.rel);
      };
      box.appendChild(row);
    });
  } catch (e) {
    box.innerHTML = '<p class="empty">Baglanti hatasi.</p>';
  }
}

/* ---------------- Viewer ---------------- */
let viewingRel = null;
let viewingItem = null;

function fileUrl(rel) { return "/api/file?path=" + encodeURIComponent(rel); }

function viewerSrc(rel) { return window.__OFFLINE__ ? window.offlineFileUrl(rel) : Promise.resolve(fileUrl(rel)); }

function openFile(item, rel) {
  viewingRel = rel;
  viewingItem = item;
  document.getElementById("viewerTitle").textContent = item.name;
  const body = document.getElementById("viewerBody");
  body.innerHTML = '<p class="viewer-loading">Yukleniyor...</p>';
  document.getElementById("viewerModal").hidden = false;
  document.body.style.overflow = "hidden";
  if (!window.__OFFLINE__) {
    setHash((state.path ? "/" + encHash(state.path) : "/") + ":f=" + encodeURIComponent(item.name));
  }

  const ext = (item.ext || "").toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"].includes(ext)) {
    body.innerHTML = `<img alt="${esc(item.name)}" />`;
    viewerSrc(rel).then((u) => { body.querySelector("img").src = u; })
      .catch(() => { body.innerHTML = '<p class="viewer-loading">Gorsel okunamadi.</p>'; });
  } else if (ext === ".pdf") {
    viewPdf(rel);
  } else if (ext === ".docx") {
    viewDocx(rel);
  } else if ([".mp4", ".webm", ".ogg", ".3gp", ".m4v", ".mov"].includes(ext)) {
    body.innerHTML = '<video controls playsinline style="display:block;width:100%;height:100%;max-height:100%;background:#000;"></video>';
    const v = body.querySelector("video");
    const tryPlay = (u) => {
      if (!u || !v) return;
      v.src = u;
      const p = v.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    };
    const src = window.__OFFLINE__ ? window.offlineFileUrl(rel) : Promise.resolve(fileUrl(rel));
    src.then(tryPlay).catch(() => { body.innerHTML = '<p class="viewer-loading">Video okunamadi.</p>'; });
  } else {
    body.innerHTML = '<iframe src="about:blank"></iframe>';
    viewerSrc(rel).then((u) => { body.querySelector("iframe").src = u; })
      .catch(() => { body.innerHTML = '<p class="viewer-loading">Dosya goruntulenemedi.</p>'; });
  }
}

async function viewPdf(rel) {
  const body = document.getElementById("viewerBody");
  try {
    if (typeof pdfjsLib === "undefined") throw new Error("PDF kutuphanesi yuklenmedi");
    pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.js";
    const res = await dapi(fileUrl(rel) + "&_=" + Date.now());
    const buf = await res.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    body.innerHTML = '<div class="pdf-body"></div>';
    const wrap = body.querySelector(".pdf-body");
    const pages = await Promise.all(
      Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1))
    );
    for (const page of pages) {
      const vp = page.getViewport({ scale: 1.5 });
      const pageWrap = document.createElement("div");
      pageWrap.className = "pdf-page";
      const canvas = document.createElement("canvas");
      canvas.width = vp.width;
      canvas.height = vp.height;
      pageWrap.appendChild(canvas);
      wrap.appendChild(pageWrap);
      const ctx = canvas.getContext("2d");
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      addPdfLinkOverlays(page, vp, pageWrap, canvas);
    }
  } catch (e) {
    body.innerHTML = '<div class="pdf-body"><p class="viewer-loading">PDF goruntulenemedi. <a class="btn btn-primary" href="#" onclick="downloadCurrent(); return false;">Indir</a></p></div>';
  }
}

async function addPdfLinkOverlays(page, vp, pageWrap, canvas) {
  try {
    const annots = await page.getAnnotations();
    const links = annots.filter((a) => a.subtype === "Link" && (a.url || a.unsafeUrl));
    if (!links.length) return;
    const scale = pageWrap.clientWidth / canvas.width;
    for (const a of links) {
      const url = a.url || a.unsafeUrl;
      const [x0, y0, x1, y1] = a.rect;
      const [lx, ty] = vp.convertToViewportPoint(x0, y1);
      const [rx, by] = vp.convertToViewportPoint(x1, y0);
      const w = (rx - lx) * scale;
      const h = (by - ty) * scale;
      if (w < 2 || h < 2) continue;
      const ov = document.createElement("a");
      ov.className = "pdf-link";
      ov.href = "#";
      ov.title = url;
      ov.style.left = lx * scale + "px";
      ov.style.top = ty * scale + "px";
      ov.style.width = w + "px";
      ov.style.height = h + "px";
      ov.addEventListener("click", (e) => {
        e.preventDefault();
        openPdfLink(url);
      });
      pageWrap.appendChild(ov);
    }
  } catch (e) {
    /* link katmani olusturulamazsa PDF goruntusu korunur */
  }
}

function isYoutube(url) {
  return /youtu(?:\.be|be\.com)/i.test(String(url));
}

function youtubeIdFromUrl(url) {
  const u = String(url);
  const m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?[^#]*v=|embed\/|shorts\/))([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}

let videoDrag = null;

let videoDragInited = false;
function initVideoDrag() {
  if (videoDragInited) return; /* document dinleyicileri her acilista tekrar eklenmesin */
  const modal = document.getElementById("videoModal").querySelector(".modal.video");
  const head = modal && modal.querySelector(".modal-head");
  if (!modal || !head) return;
  videoDragInited = true;
  head.addEventListener("mousedown", videoDragStart);
  document.addEventListener("mousemove", (e) => videoDragMove(e));
  document.addEventListener("mouseup", videoDragEnd);
  head.addEventListener("touchstart", (e) => videoDragStart(e.touches ? e.touches[0] : e), { passive: false });
  document.addEventListener("touchmove", (e) => {
    const t = e.touches ? e.touches[0] : e;
    videoDragMove(t);
    if (videoDrag) e.preventDefault();
  }, { passive: false });
  document.addEventListener("touchend", videoDragEnd);
}

function videoDragStart(e) {
  const modal = document.getElementById("videoModal").querySelector(".modal.video");
  if (e.target.closest && e.target.closest("button")) return;
  const rect = modal.getBoundingClientRect();
  videoDrag = { startX: e.clientX, startY: e.clientY, left: rect.left, top: rect.top };
  modal.classList.add("dragging");
  if (e.preventDefault) e.preventDefault();
}

function videoDragMove(e) {
  if (!videoDrag) return;
  const modal = document.getElementById("videoModal").querySelector(".modal.video");
  const dx = e.clientX - videoDrag.startX;
  const dy = e.clientY - videoDrag.startY;
  modal.style.left = (videoDrag.left + dx) + "px";
  modal.style.top = (videoDrag.top + dy) + "px";
  modal.style.transform = "none";
  modal.style.margin = "0";
}

function videoDragEnd() {
  if (!videoDrag) return;
  videoDrag = null;
  const modal = document.getElementById("videoModal").querySelector(".modal.video");
  modal.classList.remove("dragging");
}

/* PDF ic baglantilari pdfjs'ten gelir; yalnizca http(s) URL'lere izin ver
 * (javascript:/data: vb. uygulama kokeninde calisir). */
function safeWebUrl(url) {
  try {
    const u = new URL(String(url), location.href);
    if (u.protocol === "https:" || u.protocol === "http:") return u.href;
  } catch (_) {}
  return null;
}

function openPdfLink(url) {
  const title = (viewingItem && viewingItem.name) || "Bağlantı";
  const safe = safeWebUrl(url);
  if (!safe) { toast("Bu baglanti turu desteklenmiyor", "error"); return; }
  if (isYoutube(safe)) {
    const id = youtubeIdFromUrl(safe);
    if (!id) { window.open(safe, "_blank", "noopener"); return; }
    document.getElementById("videoTitle").textContent = title;
    document.getElementById("videoFrame").innerHTML =
      '<iframe src="https://www.youtube-nocookie.com/embed/' + id +
      '?autoplay=1&rel=0&playsinline=1" title="YouTube video" ' +
      'allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>';
    document.getElementById("videoOpenLink").href = safe;
    document.getElementById("videoModal").hidden = false;
    initVideoDrag();
    return;
  }
  document.getElementById("webTitle").textContent = title;
  document.getElementById("webTitle").title = safe;
  document.getElementById("webFrame").src = safe;
  document.getElementById("webOpenLink").href = safe;
  document.getElementById("webModal").hidden = false;
}

function closeVideo() {
  document.getElementById("videoModal").hidden = true;
  document.getElementById("videoFrame").innerHTML = "";
  const m = document.getElementById("videoModal").querySelector(".modal.video");
  if (m) { m.style.left = ""; m.style.top = ""; m.style.transform = ""; m.style.margin = ""; }
}

function closeWeb() {
  document.getElementById("webModal").hidden = true;
  document.getElementById("webFrame").src = "about:blank";
}

async function viewDocx(rel) {
  const body = document.getElementById("viewerBody");
  try {
    const res = await dapi(fileUrl(rel) + "&_=" + Date.now());
    const buf = await res.arrayBuffer();
    const result = await mammoth.convertToHtml({ arrayBuffer: buf });
    const isOtt = /osmanlica|osmanlıca/i.test(rel);
    body.innerHTML = '<div class="doc-body' + (isOtt ? " ott-mode" : "") + '">' + result.value + "</div>";
    beautifyArabic(body);
    body.querySelectorAll("p").forEach((p) => {
      const text = p.textContent.trim();
      if (/^(Meal|Meâl):/i.test(text) || /^(Mesaj|Not):/i.test(text)) p.classList.add("meal");
      if (/^[A-ZĞÜŞİÖÇ].*Bahri|BÖLÜM|BAHIR|DUASI|DASI|SURESİ|Ayet|Âyet/i.test(text) && text.length < 60) {
        p.classList.add("section");
      }
    });
    groupDocArabic(body);
  } catch (e) {
    body.innerHTML = '<p class="viewer-loading">Dokuman goruntulenemedi. Indirerek acabilirsiniz.</p>';
  }
}

const AR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const OTT_RE = /[پچژگڭڤۆۈۉۋۏەھۀۂ]/;

function beautifyArabic(container) {
  const blocks = container.querySelectorAll("p, li, div, h1, h2, h3, h4");
  blocks.forEach((el) => {
    if (el.classList.contains("ar")) return;
    const text = el.textContent || "";
    const letters = text.replace(/\s/g, "");
    if (!letters) return;
    const arCount = (letters.match(AR_RE) || []).length;
    if (arCount > 3 && arCount / letters.length > 0.3) {
      el.classList.add("ar");
      if (OTT_RE.test(text)) el.classList.add("ott");
    }
  });
}

function groupDocArabic(container) {
  const doc = container.querySelector(".doc-body");
  if (!doc) return;
  const top = document.createElement("div");
  top.className = "doc-ar";
  const bottom = document.createElement("div");
  bottom.className = "doc-tr";
  Array.from(doc.children).forEach((el) => {
    (el.classList && el.classList.contains("ar") ? top : bottom).appendChild(el);
  });
  doc.appendChild(top);
  doc.appendChild(bottom);
}

function closeViewer() {
  document.getElementById("viewerModal").hidden = true;
  document.body.style.overflow = "";
  document.getElementById("viewerBody").innerHTML = "";
  viewingRel = null;
  viewingItem = null;
  closeViewerMenu();
  if (!window.__OFFLINE__ && location.hash.includes(":f=")) history.replaceState(null, "", "#/" + state.path);
}
function downloadCurrent() {
  if (window.__OFFLINE__) { if (viewingRel) window.offlineDownload(viewingRel, (viewingItem && viewingItem.name) || ""); return; }
  if (viewingRel) window.open("/api/download?path=" + encodeURIComponent(viewingRel), "_blank");
}

/* ---------------- Viewer menu (⋮) ---------------- */
let viewerMenu = null;

function closeViewerMenu() {
  if (viewerMenu) {
    viewerMenu.remove();
    viewerMenu = null;
  }
}

function openViewerMenu(e) {
  e.stopPropagation();
  if (viewerMenu) { closeViewerMenu(); return; }
  const menu = document.createElement("div");
  menu.className = "item-menu viewer-menu";

  const isEditable = viewingItem && viewingItem.type === "file" && /\.(txt|md|docx)$/i.test(viewingItem.name);

  const indir = document.createElement("button");
  indir.className = "menu-item";
  indir.textContent = "⬇ İndir";
  indir.onclick = (ev) => {
    ev.stopPropagation();
    closeViewerMenu();
    downloadCurrent();
  };
  menu.appendChild(indir);

  if (isEditable) {
    const duzenle = document.createElement("button");
    duzenle.className = "menu-item";
    duzenle.textContent = "✏️ Düzenle";
    duzenle.onclick = (ev) => {
      ev.stopPropagation();
      closeViewerMenu();
      openEdit(viewingItem, viewingRel);
    };
    menu.appendChild(duzenle);
  }

  const kapat = document.createElement("button");
  kapat.className = "menu-item";
  kapat.textContent = "✕ Kapat";
  kapat.onclick = (ev) => {
    ev.stopPropagation();
    closeViewerMenu();
    closeViewer();
  };
  menu.appendChild(kapat);

  document.body.appendChild(menu);
  viewerMenu = menu;
  const r = e.currentTarget.getBoundingClientRect();
  menu.style.position = "fixed";
  menu.style.top = r.bottom + 6 + "px";
  menu.style.right = (window.innerWidth - r.right) + "px";
}

/* ---------------- Init ---------------- */
function preprocessImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const MAX = 4000;
      const scale = Math.min(1, MAX / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const cv = document.createElement("canvas");
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h);
      const d = data.data;
      const contrast = 1.35;
      const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
      for (let i = 0; i < d.length; i += 4) {
        let v = factor * (d[i] - 128) + 128;
        v = v < 0 ? 0 : v > 255 ? 255 : v;
        const gray = 0.299 * v + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        d[i] = gray;
        d[i + 1] = gray;
        d[i + 2] = gray;
      }
      ctx.putImageData(data, 0, 0);
      cv.toBlob((blob) => resolve(blob), "image/png");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Gorsel okunamadi"));
    };
    img.src = url;
  });
}

/* PDF/OCR'a girecek gorseli PNG/JPEG disindan (webp/gif/bmp) PNG'ye
 * cevirir; pdf-lib ve gorsel okuyucular yalnizca PNG/JPEG gobmez. */
function asPdfImage(file) {
  const t = String((file && file.type) || "").toLowerCase();
  const n = String((file && file.name) || "").toLowerCase();
  if (t === "image/png" || t === "image/jpeg" || /\.(png|jpe?g)$/.test(n)) return Promise.resolve(file);
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const cv = document.createElement("canvas");
        cv.width = img.width;
        cv.height = img.height;
        cv.getContext("2d").drawImage(img, 0, 0);
        cv.toBlob((b) => (b ? resolve(b) : reject(new Error("Gorsel cevrilemedi"))), "image/png");
      } catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Gorsel okunamadi")); };
    img.src = url;
  });
}

/* ---------------- Scan page stack + crop ---------------- */
function renderScanStack() {
  const stack = document.getElementById("scanStack");
  stack.innerHTML = "";
  if (!state.scanFiles.length) { stack.hidden = true; return; }
  stack.hidden = false;
  state.scanFiles.forEach((f, i) => {
    const page = document.createElement("div");
    page.className = "scan-page";
    const head = document.createElement("div");
    head.className = "scan-page-head";
    const lbl = document.createElement("span");
    lbl.textContent = (i + 1) + ". sayfa";
    const btns = document.createElement("span");
    const cropB = document.createElement("button");
    cropB.className = "btn btn-ghost";
    cropB.textContent = "✂ Kırp";
    cropB.onclick = (ev) => { ev.stopPropagation(); openCrop(i); };
    const delB = document.createElement("button");
    delB.className = "btn btn-ghost";
    delB.textContent = "🗑 Sil";
    delB.onclick = (ev) => { ev.stopPropagation(); removeScanPage(i); };
    btns.appendChild(cropB);
    btns.appendChild(delB);
    head.appendChild(lbl);
    head.appendChild(btns);
    const img = document.createElement("img");
    img.src = URL.createObjectURL(f);
    page.appendChild(head);
    page.appendChild(img);
    stack.appendChild(page);
  });
}

function removeScanPage(i) {
  const removed = state.scanFiles.splice(i, 1)[0];
  /* Aktif/OCR sayfasi silindiyse kalan son sayfaya bagla; yoksa butun
   * sayfalar silinince temizle (buton "kamera ile cekin" demesin). */
  if (!state.scanFiles.includes(state.scanFile)) {
    state.scanFile = state.scanFiles[state.scanFiles.length - 1] || null;
    state.scanOcrFile = null;
    state.scanTextReady = false;
  } else if (state.scanOcrFile === removed) {
    state.scanOcrFile = null;
    state.scanTextReady = false;
  }
  renderScanStack();
}

let cropState = { index: -1, scaleX: 1, scaleY: 1 };

function openCrop(i) {
  cropState.index = i;
  const f = state.scanFiles[i];
  if (!f) return;
  const img = document.getElementById("cropImage");
  const rect = document.getElementById("cropRect");
  img.onload = () => {
    const stage = document.getElementById("cropStage");
    const sw = stage.clientWidth;
    const dispH = img.clientHeight || (sw * img.naturalHeight / img.naturalWidth);
    cropState.scaleX = img.naturalWidth / sw;
    cropState.scaleY = img.naturalHeight / dispH;
    const m = 24;
    rect.style.left = m + "px";
    rect.style.top = m + "px";
    rect.style.width = Math.max(40, sw - m * 2) + "px";
    rect.style.height = Math.max(40, dispH - m * 2) + "px";
    rect.style.display = "block";
  };
  img.src = URL.createObjectURL(f);
  document.getElementById("cropModal").hidden = false;
}

function closeCrop() {
  document.getElementById("cropModal").hidden = true;
  document.getElementById("cropRect").style.display = "none";
  document.getElementById("cropImage").removeAttribute("src");
  cropState.index = -1;
}

function confirmCrop() {
  const i = cropState.index;
  if (i < 0) return;
  const rect = document.getElementById("cropRect");
  const img = document.getElementById("cropImage");
  const x = parseFloat(rect.style.left) * cropState.scaleX;
  const y = parseFloat(rect.style.top) * cropState.scaleY;
  const w = parseFloat(rect.style.width) * cropState.scaleX;
  const h = parseFloat(rect.style.height) * cropState.scaleY;
  const cv = document.createElement("canvas");
  cv.width = Math.round(w);
  cv.height = Math.round(h);
  cv.getContext("2d").drawImage(img, x, y, w, h, 0, 0, cv.width, cv.height);
  cv.toBlob(async (blob) => {
    blob.name = (state.scanFiles[i] && state.scanFiles[i].name) || "crop.png";
    state.scanFiles[i] = blob;
    if (i === state.scanFiles.length - 1) {
      state.scanFile = blob;
      state.scanOcrFile = blob;
    }
    closeCrop();
    renderScanStack();
    toast("Gorsel kirpildi");
  }, "image/png");
}

let cropDrag = null;

function cropPos(e) {
  const r = document.getElementById("cropStage").getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

document.getElementById("cropRect").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  const rect = document.getElementById("cropRect");
  const rr = rect.getBoundingClientRect();
  const p = { x: e.clientX - rr.left, y: e.clientY - rr.top };
  const d = 22;
  const near = (v, t) => Math.abs(v - t) <= d;
  let mode = "move";
  if (near(p.x, 0) && near(p.y, 0)) mode = "nw";
  else if (near(p.x, rr.width) && near(p.y, 0)) mode = "ne";
  else if (near(p.x, 0) && near(p.y, rr.height)) mode = "sw";
  else if (near(p.x, rr.width) && near(p.y, rr.height)) mode = "se";
  cropDrag = {
    mode,
    startX: p.x,
    startY: p.y,
    startL: parseFloat(rect.style.left),
    startT: parseFloat(rect.style.top),
    startW: parseFloat(rect.style.width),
    startH: parseFloat(rect.style.height),
  };
  document.getElementById("cropStage").setPointerCapture(e.pointerId);
});

document.getElementById("cropStage").addEventListener("pointermove", (e) => {
  if (!cropDrag) return;
  e.preventDefault();
  const p = cropPos(e);
  const dd = cropDrag;
  const stage = document.getElementById("cropStage");
  const rect = document.getElementById("cropRect");
  const maxW = stage.clientWidth;
  const maxH = stage.clientHeight;
  const min = 40;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dx = p.x - dd.startX;
  const dy = p.y - dd.startY;
  let l = dd.startL, t = dd.startT, w = dd.startW, h = dd.startH;
  if (dd.mode === "move") {
    l = clamp(dd.startL + dx, 0, maxW - w);
    t = clamp(dd.startT + dy, 0, maxH - h);
  } else if (dd.mode === "se") {
    w = clamp(dd.startW + dx, min, maxW - dd.startL);
    h = clamp(dd.startH + dy, min, maxH - dd.startT);
  } else if (dd.mode === "nw") {
    l = clamp(dd.startL + dx, 0, dd.startL + dd.startW - min);
    t = clamp(dd.startT + dy, 0, dd.startT + dd.startH - min);
    w = dd.startL + dd.startW - l;
    h = dd.startT + dd.startH - t;
  } else if (dd.mode === "ne") {
    w = clamp(dd.startW + dx, min, maxW - dd.startL);
    t = clamp(dd.startT + dy, 0, dd.startT + dd.startH - min);
    h = dd.startT + dd.startH - t;
  } else if (dd.mode === "sw") {
    l = clamp(dd.startL + dx, 0, dd.startL + dd.startW - min);
    w = dd.startL + dd.startW - l;
    h = clamp(dd.startH + dy, min, maxH - dd.startT);
  }
  rect.style.left = l + "px";
  rect.style.top = t + "px";
  rect.style.width = w + "px";
  rect.style.height = h + "px";
});

function cropEnd() { cropDrag = null; }
document.getElementById("cropStage").addEventListener("pointerup", cropEnd);
document.getElementById("cropStage").addEventListener("pointercancel", cropEnd);

document.getElementById("scanInput").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  state.scanFile = f;
  state.scanOcrFile = null;
  state.scanTextReady = false;
  state.scanFiles.push(f);
  renderScanStack();
  const prog = document.getElementById("scanProgress");
  prog.hidden = false;
  prog.textContent = "Gorsel isleniyor (" + state.scanFiles.length + ". sayfa)...";
  try {
    state.scanOcrFile = await preprocessImage(f);
    prog.hidden = true;
  } catch (err) {
    prog.textContent = "Gorsel islenemedi, orijinal kullanilacak.";
    setTimeout(() => { prog.hidden = true; }, 2500);
  }
});
const initialRaw = location.hash.replace(/^#/, "");
const initialParts = initialRaw.split(":f=");
const initialPath = decHash(initialParts[0].replace(/^\//, ""));
state.path = initialPath;
/* Derin baglantida dosya acilisi: liste hazir olunca load() acar. */
if (initialParts[1]) pendingOpenFile = decHash(initialParts[1]);
if (!initialPath && history.state === null) history.pushState({ guard: true }, "", location.hash || "#/");
document.querySelectorAll('input[name="sfmt"]').forEach((r) => r.addEventListener("change", toggleScanFormat));
document.getElementById("viewerModal").addEventListener("click", (e) => {
  if (e.target.id === "viewerModal") closeViewer();
});
document.getElementById("videoModal").addEventListener("click", (e) => {
  if (e.target.id === "videoModal") closeVideo();
});
document.getElementById("webModal").addEventListener("click", (e) => {
  if (e.target.id === "webModal") closeWeb();
});
document.getElementById("uploadModal").addEventListener("click", (e) => {
  if (e.target.id === "uploadModal") closeUpload();
});
document.getElementById("scanModal").addEventListener("click", (e) => {
  if (e.target.id === "scanModal") closeScan();
});
document.getElementById("cropModal").addEventListener("click", (e) => {
  if (e.target.id === "cropModal") closeCrop();
});
document.getElementById("searchModal").addEventListener("click", (e) => {
  if (e.target.id === "searchModal") closeSearch();
});
document.getElementById("moveModal").addEventListener("click", (e) => {
  if (e.target.id === "moveModal") closeMoveModal();
});
document.getElementById("newTextModal").addEventListener("click", (e) => {
  if (e.target.id === "newTextModal") closeNewText();
});
document.getElementById("renameModal").addEventListener("click", (e) => {
  if (e.target.id === "renameModal") closeRename();
});
document.getElementById("editModal").addEventListener("click", (e) => {
  if (e.target.id === "editModal") closeEdit();
});
document.getElementById("searchInput").addEventListener("input", onSearchInput);
document.getElementById("searchInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); runSearch(); }
});
document.addEventListener("click", (e) => {
  if (activeMenu && !activeMenu.contains(e.target)) closeItemMenu();
  if (viewerMenu && !viewerMenu.contains(e.target)) closeViewerMenu();
  if (!document.getElementById("catMenu").hidden && !e.target.closest(".topbar") && !e.target.closest("#catMenu")) closeCatMenu();
  if (!document.getElementById("uploadMenu").hidden && !e.target.closest(".upload-wrap")) closeUploadMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeViewer(); closeUpload(); closeScan(); closeCrop(); closeItemMenu(); closeViewerMenu(); closeSearch(); closeMoveModal(); closeNewText(); closeRename(); closeEdit(); closeCatMenu(); closeUploadMenu(); }
});

if (!window.__OFFLINE__ && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
  let swRefreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (swRefreshing) return;
    swRefreshing = true;
    window.location.reload();
  });
  function autoPrecache() {
    if (!navigator.onLine) return;
    /* Onaysiz tum kitapligi indirmek mobil veri israfidir; yalnizca
     * kullanici "Tumunu Onbellege Al" ile onay verdiyse calisir. */
    let opted = false;
    try { opted = localStorage.getItem("dk-precache-optin") === "1"; } catch (_) {}
    if (!opted) return;
    navigator.serviceWorker.ready.then(postPrecache);
  }
  window.addEventListener("load", autoPrecache);
  window.addEventListener("online", autoPrecache);
}

load();

const APP_VERSION = "v75";
const verEl = document.getElementById("appVersion");
if (verEl) {
  verEl.textContent = "Sürüm " + APP_VERSION + " · APK DiniKutuphane-" + APP_VERSION + ".apk";
  verEl.title = "Uygulama: " + APP_VERSION + " | APK: DiniKutuphane-" + APP_VERSION + ".apk";
}

/* Android geri tusu (MainActivity.onBackPressed) bu bayragi bekler:
 * dinleyiciler ve navigasyon hazir olmadan dknativeback gonderilmez. */
window.__DKREADY__ = true;
