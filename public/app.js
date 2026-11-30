(() => {
  const urlParams = new URLSearchParams(window.location.search);
  const shareKey = urlParams.get("key") || "";

  let adminToken = "";
  let pins = [];
  let viewMode = window.innerWidth < 768 ? "list" : "board";
  let pendingDropCoords = null;
  let pendingDroppedFile = null;
  let pendingJpegPages = [];
  let pdfJsPromise = null;

  function ensurePdfJs() {
    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.js";
      return Promise.resolve(window.pdfjsLib);
    }
    if (pdfJsPromise) return pdfJsPromise;
    pdfJsPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/vendor/pdf.min.js";
      script.onload = () => {
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.js";
          resolve(window.pdfjsLib);
        } else {
          reject(new Error("Gagal memuatkan penukar PDF"));
        }
      };
      script.onerror = () => reject(new Error("Gagal memuat turun penukar PDF"));
      document.head.appendChild(script);
    });
    return pdfJsPromise;
  }

  // DOM elements
  const boardTitleEl = document.getElementById("boardTitle");
  const corkboard = document.getElementById("corkboard");
  const emptyState = document.getElementById("emptyState");
  const btnViewBoard = document.getElementById("btnViewBoard");
  const btnViewList = document.getElementById("btnViewList");
  const btnPost = document.getElementById("btnPost");
  const btnAdminToggle = document.getElementById("btnAdminToggle");
  const btnLock = document.getElementById("btnLock");
  const adminBanner = document.getElementById("adminBanner");
  const accessDenied = document.getElementById("accessDenied");

  const pinModal = document.getElementById("pinModal");
  const pinForm = document.getElementById("pinForm");
  const pinInput = document.getElementById("pinInput");
  const pinError = document.getElementById("pinError");

  const uploadModal = document.getElementById("uploadModal");
  const uploadForm = document.getElementById("uploadForm");
  const fileInput = document.getElementById("fileInput");
  const pdfStatus = document.getElementById("pdfStatus");
  const previewBox = document.getElementById("previewBox");
  const previewImg = document.getElementById("previewImg");
  const titleInput = document.getElementById("titleInput");
  const sizeSelect = document.getElementById("sizeSelect");
  const uploadError = document.getElementById("uploadError");
  const btnUploadSubmit = document.getElementById("btnUploadSubmit");

  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxCaption = document.getElementById("lightboxCaption");
  const lightboxClose = document.getElementById("lightboxClose");
  const toastEl = document.getElementById("toast");

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toastEl.classList.add("hidden"), 2800);
  }

  function apiHeaders(extra = {}) {
    const h = { ...extra };
    if (shareKey) h["X-Share-Key"] = shareKey;
    if (adminToken) h["X-Admin-Token"] = adminToken;
    return h;
  }

  function setViewMode(mode) {
    viewMode = mode;
    corkboard.classList.toggle("mode-board", mode === "board");
    corkboard.classList.toggle("mode-list", mode === "list");
    btnViewBoard.classList.toggle("active", mode === "board");
    btnViewList.classList.toggle("active", mode === "list");
    renderPins();
  }

  function setAdminMode(unlocked) {
    document.body.classList.toggle("admin-unlocked", unlocked);
    btnPost.classList.toggle("hidden", !unlocked);
    adminBanner.classList.toggle("hidden", !unlocked);
    btnAdminToggle.classList.toggle("hidden", unlocked);
  }

  function isJpegFile(file) {
    if (!file) return false;
    const nameOk = /\.(jpe?g)$/i.test(file.name || "");
    const typeOk = file.type === "image/jpeg" || file.type === "image/pjpeg";
    return typeOk || nameOk;
  }

  function isPngFile(file) {
    if (!file) return false;
    const nameOk = /\.png$/i.test(file.name || "");
    const typeOk = file.type === "image/png";
    return typeOk || nameOk;
  }

  function isImageFile(file) {
    return isJpegFile(file) || isPngFile(file);
  }

  function isPdfFile(file) {
    if (!file) return false;
    const nameOk = /\.pdf$/i.test(file.name || "");
    const typeOk = file.type === "application/pdf";
    return typeOk || nameOk;
  }

  function compressJpegDataUrl(dataUrl, maxWidth = 1200, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => reject(new Error("Gagal memproses gambar JPEG"));
      img.src = dataUrl;
    });
  }

  async function convertPdfToJpegDataUrls(file) {
    const pdfjsLib = await ensurePdfJs();
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const maxPages = Math.min(pdf.numPages, 10);
    const results = [];

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetScale = Math.min(2.2, Math.max(1.0, 1200 / baseViewport.width));
      const viewport = page.getViewport({ scale: targetScale });

      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext("2d");

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport }).promise;
      results.push(canvas.toDataURL("image/jpeg", 0.82));
    }

    return { pages: results, totalPages: pdf.numPages, truncated: pdf.numPages > 10 };
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Gagal membaca fail gambar"));
      reader.readAsDataURL(file);
    });
  }

  function openModal(el) {
    el.classList.remove("hidden");
  }

  function closeModal(el) {
    el.classList.add("hidden");
  }

  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.close);
      if (target) closeModal(target);
    });
  });

  // Load config & pins
  async function init() {
    setViewMode(viewMode);
    try {
      const cfgRes = await fetch("/api/config", { headers: apiHeaders() });
      if (cfgRes.status === 403) {
        accessDenied.classList.remove("hidden");
        return;
      }
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        if (cfg.boardTitle) {
          boardTitleEl.textContent = cfg.boardTitle;
          document.title = cfg.boardTitle;
        }
      }
      await loadPins();
    } catch (err) {
      showToast("Gagal menyambung ke pelayan");
    }
  }

  async function loadPins() {
    const res = await fetch("/api/pins", { headers: apiHeaders() });
    if (res.status === 403) {
      accessDenied.classList.remove("hidden");
      return;
    }
    if (!res.ok) throw new Error("Failed to load pins");
    pins = await res.json();
    renderPins();
  }

  function renderPins() {
    corkboard.querySelectorAll(".pin-card").forEach((el) => el.remove());

    if (!pins || pins.length === 0) {
      emptyState.classList.remove("hidden");
      return;
    }
    emptyState.classList.add("hidden");

    pins.forEach((pin) => {
      const card = document.createElement("article");
      card.className = "pin-card";
      card.dataset.id = pin.id;

      if (viewMode === "board") {
        card.style.left = `${pin.x}%`;
        card.style.top = `${pin.y}%`;
        card.style.width = `${pin.width || 300}px`;
        card.style.transform = `rotate(${pin.rotation || 0}deg)`;
      }

      const pushpin = document.createElement("div");
      pushpin.className = `pushpin ${pin.pinColor || "red"}`;
      card.appendChild(pushpin);

      const imgWrap = document.createElement("div");
      imgWrap.className = "pin-img-wrap";
      const img = document.createElement("img");
      img.className = "pin-img";
      img.src = pin.imageUrl;
      img.alt = pin.title || "Gambar notis";
      img.loading = "lazy";
      img.decoding = "async";
      imgWrap.appendChild(img);
      card.appendChild(imgWrap);

      if (pin.title || pin.createdAt) {
        const meta = document.createElement("div");
        meta.className = "pin-meta";
        const titleSpan = document.createElement("span");
        titleSpan.className = "pin-title";
        titleSpan.textContent = pin.title || "";
        const dateSpan = document.createElement("span");
        dateSpan.className = "pin-date";
        dateSpan.textContent = pin.createdAt || "";
        meta.appendChild(titleSpan);
        meta.appendChild(dateSpan);
        card.appendChild(meta);
      }

      // Admin controls
      const adminBar = document.createElement("div");
      adminBar.className = "pin-admin-bar";

      const sizeBtns = document.createElement("div");
      sizeBtns.className = "pin-size-btns";
      const btnSmaller = document.createElement("button");
      btnSmaller.type = "button";
      btnSmaller.className = "btn-icon";
      btnSmaller.textContent = "－";
      btnSmaller.title = "Kecilkan";
      btnSmaller.addEventListener("click", (e) => {
        e.stopPropagation();
        resizePin(pin, -40);
      });

      const btnLarger = document.createElement("button");
      btnLarger.type = "button";
      btnLarger.className = "btn-icon";
      btnLarger.textContent = "＋";
      btnLarger.title = "Besarkan";
      btnLarger.addEventListener("click", (e) => {
        e.stopPropagation();
        resizePin(pin, 40);
      });

      sizeBtns.appendChild(btnSmaller);
      sizeBtns.appendChild(btnLarger);

      const btnDelete = document.createElement("button");
      btnDelete.type = "button";
      btnDelete.className = "btn-delete";
      btnDelete.textContent = "Padam";
      btnDelete.addEventListener("click", (e) => {
        e.stopPropagation();
        deletePin(pin);
      });

      adminBar.appendChild(sizeBtns);
      adminBar.appendChild(btnDelete);
      card.appendChild(adminBar);

      // Drag & Lightbox handling
      attachCardInteractions(card, imgWrap, pin);
      corkboard.appendChild(card);
    });
  }

  function attachCardInteractions(card, imgWrap, pin) {
    let startX = 0;
    let startY = 0;
    let origLeftPx = 0;
    let origTopPx = 0;
    let isDragging = false;
    let hasMoved = false;

    card.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      if (!adminToken || viewMode !== "board") return;

      isDragging = true;
      hasMoved = false;
      startX = e.clientX;
      startY = e.clientY;

      const boardRect = corkboard.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      origLeftPx = cardRect.left - boardRect.left + corkboard.scrollLeft;
      origTopPx = cardRect.top - boardRect.top + corkboard.scrollTop;

      card.classList.add("is-dragging");
      card.setPointerCapture(e.pointerId);
    });

    card.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
        hasMoved = true;
      }
      if (!hasMoved) return;

      const boardW = Math.max(corkboard.scrollWidth, corkboard.clientWidth);
      const boardH = Math.max(corkboard.scrollHeight, corkboard.clientHeight);
      const newLeftPct = Math.max(0, Math.min(88, ((origLeftPx + dx) / boardW) * 100));
      const newTopPct = Math.max(0, Math.min(90, ((origTopPx + dy) / boardH) * 100));

      card.style.left = `${newLeftPct.toFixed(2)}%`;
      card.style.top = `${newTopPct.toFixed(2)}%`;
    });

    card.addEventListener("pointerup", async (e) => {
      if (!isDragging) return;
      isDragging = false;
      card.classList.remove("is-dragging");
      try { card.releasePointerCapture(e.pointerId); } catch {}

      if (hasMoved) {
        const newX = parseFloat(card.style.left);
        const newY = parseFloat(card.style.top);
        pin.x = newX;
        pin.y = newY;
        await patchPin(pin.id, { x: newX, y: newY });
      }
    });

    imgWrap.addEventListener("click", () => {
      if (hasMoved) return;
      lightboxImg.src = pin.imageUrl;
      lightboxCaption.textContent = pin.title || "";
      lightbox.classList.remove("hidden");
    });
  }

  async function patchPin(id, body) {
    try {
      const res = await fetch(`/api/pins/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: apiHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error();
    } catch {
      showToast("Gagal menyimpan kedudukan");
    }
  }

  async function resizePin(pin, delta) {
    const nextWidth = Math.max(180, Math.min(560, (pin.width || 300) + delta));
    pin.width = nextWidth;
    renderPins();
    await patchPin(pin.id, { width: nextWidth });
  }

  async function deletePin(pin) {
    const label = pin.title ? `"${pin.title}"` : "notis ini";
    if (!window.confirm(`Padam ${label} daripada papan kenyataan?`)) return;

    try {
      const res = await fetch(`/api/pins/${encodeURIComponent(pin.id)}`, {
        method: "DELETE",
        headers: apiHeaders(),
      });
      if (!res.ok) throw new Error();
      pins = pins.filter((p) => p.id !== pin.id);
      renderPins();
      showToast("Notis telah dipadam");
    } catch {
      showToast("Gagal memadam notis");
    }
  }

  // View toggle
  btnViewBoard.addEventListener("click", () => setViewMode("board"));
  btnViewList.addEventListener("click", () => setViewMode("list"));

  // Admin PIN flow
  btnAdminToggle.addEventListener("click", () => {
    pinError.classList.add("hidden");
    pinInput.value = "";
    openModal(pinModal);
    setTimeout(() => pinInput.focus(), 50);
  });

  pinForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pin = pinInput.value.trim();
    if (!/^\d{4}$/.test(pin)) {
      pinError.textContent = "Sila masukkan 4 digit nombor";
      pinError.classList.remove("hidden");
      return;
    }
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: apiHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        pinError.textContent = data.error || "Kata laluan tidak tepat";
        pinError.classList.remove("hidden");
        pinInput.select();
        return;
      }
      adminToken = data.token;
      setAdminMode(true);
      closeModal(pinModal);
      showToast("Mod admin dibuka");
    } catch {
      pinError.textContent = "Ralat sambungan pelayan";
      pinError.classList.remove("hidden");
    }
  });

  btnLock.addEventListener("click", () => {
    adminToken = "";
    setAdminMode(false);
    showToast("Mod admin dikunci");
  });

  // Upload flow
  function openUploadModal(coords = null, prefillFile = null) {
    pendingDropCoords = coords;
    pendingDroppedFile = prefillFile;
    pendingJpegPages = [];
    uploadError.classList.add("hidden");
    pdfStatus.classList.add("hidden");
    pdfStatus.textContent = "";
    uploadForm.reset();
    previewBox.classList.add("hidden");
    btnUploadSubmit.disabled = false;

    if (prefillFile) {
      handleSelectedFile(prefillFile);
    }
    openModal(uploadModal);
  }

  async function handleSelectedFile(file) {
    uploadError.classList.add("hidden");
    pdfStatus.classList.add("hidden");
    pendingJpegPages = [];

    if (!isImageFile(file) && !isPdfFile(file)) {
      uploadError.textContent = "Hanya fail JPEG (.jpg / .jpeg), PNG (.png) atau PDF (.pdf) dibenarkan.";
      uploadError.classList.remove("hidden");
      fileInput.value = "";
      pendingDroppedFile = null;
      previewBox.classList.add("hidden");
      return;
    }

    try {
      if (isPdfFile(file)) {
        btnUploadSubmit.disabled = true;
        pdfStatus.textContent = "Sedang menukar PDF kepada gambar JPEG...";
        pdfStatus.classList.remove("hidden");

        const { pages, totalPages, truncated } = await convertPdfToJpegDataUrls(file);
        pendingJpegPages = pages;
        previewImg.src = pages[0];
        previewBox.classList.remove("hidden");
        pdfStatus.textContent = truncated
          ? `PDF (${totalPages} halaman) — 10 halaman pertama sedia ditampal sebagai JPEG.`
          : `PDF (${pages.length} halaman) — sedia ditampal sebagai JPEG.`;
        btnUploadSubmit.disabled = false;
      } else {
        const rawDataUrl = await readFileAsDataUrl(file);
        const compressedUrl = await compressJpegDataUrl(rawDataUrl);
        pendingJpegPages = [compressedUrl];
        previewImg.src = compressedUrl;
        previewBox.classList.remove("hidden");
      }
    } catch (err) {
      btnUploadSubmit.disabled = false;
      pdfStatus.classList.add("hidden");
      uploadError.textContent = err.message || "Gagal memproses fail";
      uploadError.classList.remove("hidden");
    }
  }

  btnPost.addEventListener("click", () => openUploadModal());

  fileInput.addEventListener("change", () => {
    pendingDroppedFile = null;
    if (fileInput.files && fileInput.files[0]) {
      handleSelectedFile(fileInput.files[0]);
    }
  });

  uploadForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const file = pendingDroppedFile || (fileInput.files && fileInput.files[0]);
    if (!file || (!isImageFile(file) && !isPdfFile(file)) || pendingJpegPages.length === 0) {
      uploadError.textContent = "Sila pilih fail JPEG (.jpg / .jpeg), PNG (.png) atau PDF (.pdf).";
      uploadError.classList.remove("hidden");
      return;
    }

    btnUploadSubmit.disabled = true;
    btnUploadSubmit.textContent = "Sedang menampal...";

    try {
      const pinColor = document.querySelector('input[name="pinColor"]:checked')?.value || "red";
      const width = parseInt(sizeSelect.value, 10) || 300;
      const baseTitle = titleInput.value.trim();
      const total = pendingJpegPages.length;

      for (let i = 0; i < total; i++) {
        const rotation = Number(((Math.random() - 0.5) * 3.0).toFixed(1));
        const baseX = pendingDropCoords
          ? pendingDropCoords.x
          : Math.min(70, 5 + ((pins.length) * 14) % 62);
        const baseY = pendingDropCoords
          ? pendingDropCoords.y
          : Math.min(70, 6 + Math.floor(((pins.length) * 14) / 62) * 28);

        const x = Math.min(76, baseX + (pendingDropCoords ? i * 6 : 0));
        const y = Math.min(80, baseY + (pendingDropCoords ? i * 4 : 0));
        const pageTitle = total > 1
          ? (baseTitle ? `${baseTitle} (${i + 1}/${total})` : `Halaman ${i + 1}/${total}`)
          : baseTitle;

        const res = await fetch("/api/pins", {
          method: "POST",
          headers: apiHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            imageBase64: pendingJpegPages[i],
            filename: `${file.name || "notice"}-${i + 1}.jpg`,
            title: pageTitle,
            x,
            y,
            width,
            pinColor,
            rotation,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          uploadError.textContent = data.error || "Gagal memuat naik gambar";
          uploadError.classList.remove("hidden");
          return;
        }
        pins.push(data);
      }

      renderPins();
      closeModal(uploadModal);
      showToast(total > 1 ? `${total} halaman berjaya ditampal ke papan!` : "Berjaya ditampal ke papan!");
    } catch {
      uploadError.textContent = "Ralat sambungan pelayan";
      uploadError.classList.remove("hidden");
    } finally {
      btnUploadSubmit.disabled = false;
      btnUploadSubmit.textContent = "Tampal di Papan";
    }
  });

  // Drop JPEG file directly onto the corkboard (when admin unlocked)
  corkboard.addEventListener("dragover", (e) => {
    if (!adminToken) return;
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
      corkboard.classList.add("drag-over-board");
    }
  });

  corkboard.addEventListener("dragleave", () => {
    corkboard.classList.remove("drag-over-board");
  });

  corkboard.addEventListener("drop", (e) => {
    corkboard.classList.remove("drag-over-board");
    if (!adminToken) return;
    const files = e.dataTransfer && e.dataTransfer.files;
    if (!files || files.length === 0) return;

    e.preventDefault();
    const file = files[0];
    if (!isImageFile(file) && !isPdfFile(file)) {
      showToast("Hanya fail JPEG (.jpg / .jpeg), PNG (.png) atau PDF (.pdf) dibenarkan");
      return;
    }

    const rect = corkboard.getBoundingClientRect();
    const boardW = Math.max(corkboard.scrollWidth, corkboard.clientWidth);
    const boardH = Math.max(corkboard.scrollHeight, corkboard.clientHeight);
    const x = Math.max(2, Math.min(78, ((e.clientX - rect.left + corkboard.scrollLeft) / boardW) * 100));
    const y = Math.max(2, Math.min(82, ((e.clientY - rect.top + corkboard.scrollTop) / boardH) * 100));
    openUploadModal({ x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) }, file);
  });

  // Lightbox close
  lightboxClose.addEventListener("click", () => lightbox.classList.add("hidden"));
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) lightbox.classList.add("hidden");
  });

  init();
})();
