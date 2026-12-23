/* ============================================================================
   Thiền Viện Trúc Lâm Tây Thiên — Vanilla JS Client (Zalo WebView Mobile-First)
   - Không framework nặng, không phụ thuộc chuột (mousemove/hover-only)
   - Không animation-on-scroll
   - 2D Canvas lá Bồ Đề vàng hổ phách đặc (falling-leaves 2D sprite)
   - Hiệu ứng mở đầu opacity/transform thuần (không blur) + sessionStorage
   - Vẽ QR payOS trực tiếp ra <canvas> bằng thư viện qrcode cục bộ
   ============================================================================ */

(function () {
  "use strict";

  const STORAGE_KEYS = {
    THEME: "tt_theme",
    LARGE_TEXT: "tt_large_text",
    ACTIVE_ORDER: "tt_active_order_code",
    LAST_PHONE: "tt_last_phone",
    INTRO_SEEN: "tt_intro_seen",
    MOCK_DB: "tt_dev_mock_orders_v1",
  };

  // Hình dáng Lá Bồ Đề vàng hổ phách đặc đồng nhất 100% với SVG icon & bokeh
  const BODHI_PATH =
    "M32 2C32.8 11 35.5 16.5 42 22.5C51.5 31 57.5 40.5 56 51.5C54.6 61.5 45.8 67.5 36.6 65.2C34.4 64.6 33.4 65.2 33.3 67.6L33.3 76.2C33.3 77.1 32.7 77.8 32 77.8C31.3 77.8 30.7 77.1 30.7 76.2L30.7 67.6C30.6 65.2 29.6 64.6 27.4 65.2C18.2 67.5 9.4 61.5 8 51.5C6.5 40.5 12.5 31 22 22.5C28.5 16.5 31.2 11 32 2Z";

  // Bản xem trước tĩnh cho GitHub Pages (dữ liệu mẫu tương tác trọn luồng không cần backend)
  const IS_DEV_MOCK = true;

  // Dữ liệu mặc định (khớp SPEC, sẽ được cập nhật động từ GET /api/event)
  const DEFAULT_EVENT = {
    slug: "tay-thien-2026-12-20",
    title: "Thiền Viện Trúc Lâm Tây Thiên",
    organizer: "Đoàn TTNPT Trúc Lâm Tây Thiên",
    eventDateLabel: "Chủ Nhật, 20/12/2026 (12/11 Bính Ngọ)",
    departTime: "5h30 sáng",
    departLocation: "Cổng Đông Công viên Hòa Bình (Đường Đỗ Nhuận, Bắc Từ Liêm, HN)",
    departMapsUrl: "https://goo.gl/maps/2sFC7FztnNaRq5EN6",
    returnTime: "16h00 chiều",
    returnLocation: "Bãi đỗ xe Thiền Viện Trúc Lâm Tây Thiên",
    feeVnd: 50000,
    feeNote: "50.000đ / 1 người / 2 chiều",
    expireHours: 48,
    policyNote: "Tự động hủy đơn nếu không chuyển khoản trong vòng 48 giờ; không hoàn lệ phí khi hủy.",
    contactName: "Phật tử Chân Mỹ Sao",
    contactShortName: "Thanh Thủy",
    contactPhone: "0398528193",
    contactPhoneDisplay: "0398 528 193",
  };

  const state = {
    event: { ...DEFAULT_EVENT },
    activeTab: "register",
    currentReg: null,
    pollTimer: null,
    pollStartedAt: 0,
    countdownTimer: null,
    isSubmitting: false,
    introSpeed: 1,
    introTimers: [],
    introPlaying: false,
    lastBellOrderCode: null,
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function formatVnd(amount) {
    return `${Number(amount || 0).toLocaleString("vi-VN")}đ`;
  }

  function normalizePhoneClient(raw) {
    let digits = String(raw || "").replace(/[^\d+]/g, "");
    if (digits.startsWith("+84")) digits = "0" + digits.slice(3);
    else if (digits.startsWith("84") && digits.length === 11) digits = "0" + digits.slice(2);
    digits = digits.replace(/\D/g, "");
    return /^0[35789]\d{8}$/.test(digits) ? digits : null;
  }

  function normalizeNameClient(raw) {
    return String(raw || "")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/[đĐ]/g, "d")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function formatRemainingMs(ms) {
    if (ms <= 0) return "00:00:00";
    const totalSec = Math.floor(ms / 1000);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return [hrs, mins, secs].map((n) => String(n).padStart(2, "0")).join(":");
  }

  function showAlert(message, type = "info") {
    const el = $("global-alert");
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = "";
      return;
    }
    el.className = `alert-banner alert-banner--${type}`;
    el.textContent = message;
    el.hidden = false;
  }

  // ==========================================================================
  // 1. Theme (Dark default #0E0D0C <-> Light #FAF8F4) & A+ Large Text Mode
  // ==========================================================================

  function initHeaderControls() {
    const btnTheme = $("btn-theme-toggle");
    const btnLarge = $("btn-large-text");
    const metaTheme = $("meta-theme-color");

    const syncLargeBtn = () => {
      const isLarge = document.documentElement.classList.contains("large-text");
      btnLarge.setAttribute("aria-pressed", isLarge ? "true" : "false");
    };
    syncLargeBtn();

    btnLarge.addEventListener("click", () => {
      const next = !document.documentElement.classList.contains("large-text");
      document.documentElement.classList.toggle("large-text", next);
      syncLargeBtn();
      try {
        localStorage.setItem(STORAGE_KEYS.LARGE_TEXT, next ? "1" : "0");
      } catch {}
    });

    btnTheme.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme") || "dark";
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      if (metaTheme) {
        metaTheme.setAttribute("content", next === "light" ? "#FAF8F4" : "#0E0D0C");
      }
      try {
        localStorage.setItem(STORAGE_KEYS.THEME, next);
      } catch {}
    });
  }

  // ==========================================================================
  // 2. 2D Canvas Falling Bodhi Leaves (falling-leaves skill — 2D sprite ONLY)
  // ==========================================================================

  function initHeroFallingLeaves() {
    const canvas = $("hero-leaves-canvas");
    const hero = $("hero-section");
    if (!canvas || !hero) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const path2d = typeof Path2D !== "undefined" ? new Path2D(BODHI_PATH) : null;
    if (!path2d) return;

    // Dựng sẵn 2 sprite offscreen 1 lần: mặt trước vàng hổ phách đặc, mặt sau vàng trầm ấm
    function createLeafSprite(topColor, bottomColor) {
      const off = document.createElement("canvas");
      off.width = 64;
      off.height = 80;
      const octx = off.getContext("2d");
      const grad = octx.createLinearGradient(12, 4, 52, 74);
      grad.addColorStop(0, topColor);
      grad.addColorStop(1, bottomColor);
      octx.fillStyle = grad;
      octx.fill(path2d);
      return off;
    }

    const sprites = {
      face: createLeafSprite("#F5B959", "#E89A3C"),
      back: createLeafSprite("#D7882C", "#B46717"),
    };

    let width = 0;
    let height = 0;
    let leaves = [];
    let rafId = null;
    let lastTime = 0;
    let isHeroVisible = true;

    function spawnLeaf(randomY) {
      const layerRand = Math.random();
      const isFar = layerRand < 0.45;
      const scale = isFar
        ? 0.24 + Math.random() * 0.14
        : 0.36 + Math.random() * 0.18;
      return {
        x: Math.random() * Math.max(width, 320),
        y: randomY ? Math.random() * Math.max(height, 260) : -32 - Math.random() * 48,
        scale,
        fall: isFar ? 14 + Math.random() * 10 : 22 + Math.random() * 14,
        spin: Math.random() * Math.PI * 2,
        spinRate: (0.85 + Math.random() * 0.95) * (Math.random() < 0.5 ? 1 : -1),
        roll: (Math.random() - 0.5) * 1.1,
        rollRate: (0.2 + Math.random() * 0.38) * (Math.random() < 0.5 ? 1 : -1),
        slip: 14 + Math.random() * 18,
        alpha: isFar ? 0.34 + Math.random() * 0.16 : 0.52 + Math.random() * 0.22,
      };
    }

    function computeLeafCount(w, h) {
      // Mật độ thưa nhẹ đúng SPEC (6–10 lá), co giãn theo diện tích vùng Hero
      const areaRatio = Math.sqrt((w * h) / (560 * 380));
      const scaled = Math.round(8 * Math.min(1.25, Math.max(0.75, areaRatio)));
      return Math.min(10, Math.max(6, scaled));
    }

    function resizeCanvas() {
      const rect = hero.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = computeLeafCount(width, height);
      if (leaves.length === 0) {
        leaves = Array.from({ length: targetCount }, () => spawnLeaf(true));
      } else if (leaves.length < targetCount) {
        while (leaves.length < targetCount) leaves.push(spawnLeaf(true));
      } else if (leaves.length > targetCount) {
        leaves.length = targetCount;
      }

      if (reduceMotion) {
        drawFrame(0);
      }
    }

    function drawFrame(dt) {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < leaves.length; i++) {
        const l = leaves[i];
        if (dt > 0) {
          l.spin += l.spinRate * dt;
          l.roll += l.rollRate * dt;
          // Trượt ngang đồng pha 90° với trục lật của lá (falling-leaves physics)
          l.x += Math.sin(l.spin) * l.slip * dt;
          l.y += l.fall * dt;

          if (l.y > height + 36) {
            const next = spawnLeaf(false);
            leaves[i] = next;
            continue;
          }
          if (l.x < -36) l.x = width + 24;
          else if (l.x > width + 36) l.x = -24;
        }

        const cosSpin = Math.cos(l.spin);
        const sprite = cosSpin < 0 ? sprites.back : sprites.face;
        const w = 64 * l.scale;
        const h = 80 * l.scale;

        // Mờ dần khi lá tiến gần mép đáy vùng Hero để không cắt đột ngột
        const edgeFade = l.y > height * 0.72
          ? Math.max(0, 1 - (l.y - height * 0.72) / (height * 0.28))
          : 1;

        ctx.save();
        ctx.translate(l.x, l.y);
        ctx.rotate(l.roll);
        ctx.scale(cosSpin, 1);
        ctx.globalAlpha = l.alpha * edgeFade;
        ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
    }

    function tick(ts) {
      if (!isHeroVisible || document.hidden || reduceMotion) {
        rafId = null;
        return;
      }
      if (!lastTime) lastTime = ts;
      const dt = Math.min((ts - lastTime) / 1000, 1 / 30);
      lastTime = ts;
      drawFrame(dt);
      rafId = requestAnimationFrame(tick);
    }

    function startLoop() {
      if (reduceMotion || rafId !== null || !isHeroVisible || document.hidden) return;
      lastTime = 0;
      rafId = requestAnimationFrame(tick);
    }

    function stopLoop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    resizeCanvas();

    if ("ResizeObserver" in window) {
      const ro = new ResizeObserver(() => resizeCanvas());
      ro.observe(hero);
    } else {
      window.addEventListener("resize", resizeCanvas);
    }

    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          isHeroVisible = entries[0]?.isIntersecting ?? true;
          if (isHeroVisible) startLoop();
          else stopLoop();
        },
        { threshold: 0.02 }
      );
      io.observe(hero);
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopLoop();
      else startLoop();
    });

    if (reduceMotion) {
      // Khung tĩnh có bố cục hài hòa khi bật reduced motion
      drawFrame(0);
    } else {
      startLoop();
    }
  }

  // ==========================================================================
  // 3. Intro Animation (Title + Word-by-word pure opacity/transform, NO blur)
  // ==========================================================================

  function clearIntroTimers() {
    state.introTimers.forEach((id) => clearTimeout(id));
    state.introTimers = [];
  }

  function wrapLeadWordsForIntro(leadEl) {
    // Tách text node thành các từ trong span.intro-word nhưng giữ nguyên thẻ highlight/link
    const walk = (node) => {
      const children = Array.from(node.childNodes);
      for (const child of children) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = child.textContent || "";
          if (!text.trim()) continue;
          const frag = document.createDocumentFragment();
          const parts = text.split(/(\s+)/);
          for (const part of parts) {
            if (!part) continue;
            if (/^\s+$/.test(part)) {
              frag.appendChild(document.createTextNode(part));
            } else {
              const span = document.createElement("span");
              span.className = "intro-word";
              span.textContent = part;
              frag.appendChild(span);
            }
          }
          child.replaceWith(frag);
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          if (child.classList.contains("intro-word")) continue;
          walk(child);
        }
      }
    };
    walk(leadEl);
    return Array.from(leadEl.querySelectorAll(".intro-word"));
  }

  function finishIntroImmediately() {
    clearIntroTimers();
    state.introPlaying = false;
    const titleEl = $("hero-title");
    const leadEl = $("hero-lead");
    const controlsEl = $("intro-controls");
    const btnFast = $("btn-intro-fast");

    if (titleEl) {
      titleEl.classList.remove("intro-prep");
      titleEl.classList.add("intro-show");
    }
    if (leadEl) {
      leadEl.querySelectorAll(".intro-word").forEach((w) => w.classList.add("is-in"));
    }
    if (controlsEl) controlsEl.hidden = true;
    if (btnFast) btnFast.classList.remove("is-active");
    try {
      sessionStorage.setItem(STORAGE_KEYS.INTRO_SEEN, "1");
    } catch {}
  }

  function playIntro(forceReplay) {
    const titleEl = $("hero-title");
    const leadEl = $("hero-lead");
    const controlsEl = $("intro-controls");
    const btnFast = $("btn-intro-fast");
    if (!titleEl || !leadEl) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let alreadySeen = false;
    try {
      alreadySeen = sessionStorage.getItem(STORAGE_KEYS.INTRO_SEEN) === "1";
    } catch {}

    if (reduceMotion || (!forceReplay && alreadySeen)) {
      finishIntroImmediately();
      return;
    }

    clearIntroTimers();
    state.introSpeed = 1;
    state.introPlaying = true;
    if (btnFast) btnFast.classList.remove("is-active");

    const words = wrapLeadWordsForIntro(leadEl);
    words.forEach((w) => w.classList.remove("is-in"));

    titleEl.style.setProperty("--intro-title-dur", "480ms");
    leadEl.style.setProperty("--intro-word-dur", "340ms");
    titleEl.classList.remove("intro-show");
    titleEl.classList.add("intro-prep");
    if (controlsEl) controlsEl.hidden = false;

    const ripple = $("intro-ripple");
    if (ripple) {
      ripple.classList.remove("is-pulsing");
      void ripple.offsetWidth;
      ripple.classList.add("is-pulsing");
    }

    // Force reflow trước khi hiện tiêu đề
    void titleEl.offsetWidth;
    requestAnimationFrame(() => {
      titleEl.classList.remove("intro-prep");
      titleEl.classList.add("intro-show");
    });

    let index = 0;
    const scheduleNext = () => {
      if (!state.introPlaying) return;
      if (index >= words.length) {
        const endId = setTimeout(() => {
          finishIntroImmediately();
        }, Math.round(320 / state.introSpeed));
        state.introTimers.push(endId);
        return;
      }
      const stepDelay = Math.round((index === 0 ? 220 : 58) / state.introSpeed);
      const tid = setTimeout(() => {
        if (!state.introPlaying) return;
        words[index].classList.add("is-in");
        index += 1;
        scheduleNext();
      }, stepDelay);
      state.introTimers.push(tid);
    };

    scheduleNext();
  }

  function initIntroControls() {
    const btnFast = $("btn-intro-fast");
    const btnSkip = $("btn-intro-skip");
    const btnReplay = $("btn-replay-intro");

    if (btnFast) {
      btnFast.addEventListener("click", () => {
        state.introSpeed = 4;
        btnFast.classList.add("is-active");
        const leadEl = $("hero-lead");
        if (leadEl) leadEl.style.setProperty("--intro-word-dur", "140ms");
      });
    }

    if (btnSkip) {
      btnSkip.addEventListener("click", () => {
        finishIntroImmediately();
      });
    }

    if (btnReplay) {
      btnReplay.addEventListener("click", () => {
        try {
          sessionStorage.removeItem(STORAGE_KEYS.INTRO_SEEN);
        } catch {}
        window.scrollTo({ top: 0, behavior: "smooth" });
        setTimeout(() => playIntro(true), 180);
      });
    }
  }

  // ==========================================================================
  // 4. Populate Event Data (GET /api/event)
  // ==========================================================================

  function applyEventToDom(ev) {
    state.event = { ...DEFAULT_EVENT, ...ev };
    const e = state.event;

    const setText = (id, text) => {
      const el = $(id);
      if (el) el.textContent = text;
    };

    setText("brand-organizer", e.organizer);
    setText("hero-event-date", e.eventDateLabel);
    setText("hero-title", e.title);
    setText("hl-date", e.eventDateLabel.split("(")[0].trim());
    setText("hl-depart-time", e.departTime);
    setText("hl-return-time", e.returnTime);
    setText("hl-fee", formatVnd(e.feeVnd));

    const hlLink = $("hl-depart-link");
    if (hlLink) hlLink.href = e.departMapsUrl;

    setText("fact-depart-time", e.departTime);
    setText("fact-depart-location", e.departLocation);
    const factMap = $("fact-maps-link");
    if (factMap) factMap.href = e.departMapsUrl;

    setText("fact-return-time", e.returnTime);
    setText("fact-return-location", e.returnLocation);
    const factFeeEl = $("fact-fee");
    if (factFeeEl) {
      factFeeEl.textContent = "";
      const numSpan = document.createElement("span");
      numSpan.className = "mono-num";
      numSpan.textContent = formatVnd(e.feeVnd);
      factFeeEl.append(numSpan, " / 1 người / 2 chiều");
    }
    setText("fact-policy", e.policyNote);

    setText("commit-depart-time", e.departTime);
    setText("commit-depart-loc", e.departLocation.split("(")[0].trim());
    setText("commit-return-time", e.returnTime);

    const submitLabel = document.querySelector("#btn-submit-register .btn-label");
    if (submitLabel) {
      submitLabel.textContent = `Tiếp tục lấy mã QR chuyển khoản (${formatVnd(e.feeVnd)})`;
    }

    setText("footer-org", e.organizer);
    const footerPhone = $("footer-phone");
    if (footerPhone) {
      footerPhone.href = `tel:${e.contactPhone}`;
      footerPhone.textContent = `${e.contactPhoneDisplay} · ${e.contactShortName}`;
    }
  }

  async function loadActiveEvent() {
    // Bản tĩnh GitHub Pages dùng trực tiếp dữ liệu đợt lễ chuẩn (không gọi /api/event để tránh 404 console)
    applyEventToDom(DEFAULT_EVENT);
  }

  // ==========================================================================
  // 5. WAI-ARIA 2-Tab Navigation
  // ==========================================================================

  function switchTab(tabKey, focusTabBtn = false) {
    state.activeTab = tabKey;
    const isRegister = tabKey === "register";
    const tablist = document.querySelector(".tablist");
    const tabReg = $("tab-register");
    const tabLookup = $("tab-lookup");
    const panelReg = $("panel-register");
    const panelLookup = $("panel-lookup");

    if (tablist) tablist.setAttribute("data-active-index", isRegister ? "0" : "1");

    tabReg.setAttribute("aria-selected", isRegister ? "true" : "false");
    tabReg.tabIndex = isRegister ? 0 : -1;
    tabLookup.setAttribute("aria-selected", !isRegister ? "true" : "false");
    tabLookup.tabIndex = !isRegister ? 0 : -1;

    panelReg.hidden = !isRegister;
    panelLookup.hidden = isRegister;

    if (focusTabBtn) {
      (isRegister ? tabReg : tabLookup).focus();
    }

    if (!isRegister) {
      const lookupInput = $("input-lookup-phone");
      if (lookupInput && !lookupInput.value) {
        try {
          const lastPhone = localStorage.getItem(STORAGE_KEYS.LAST_PHONE);
          if (lastPhone) lookupInput.value = lastPhone;
        } catch {}
      }
    }
  }

  function initTabs() {
    const tabReg = $("tab-register");
    const tabLookup = $("tab-lookup");

    tabReg.addEventListener("click", () => switchTab("register"));
    tabLookup.addEventListener("click", () => switchTab("lookup"));

    const onKeyDown = (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
        e.preventDefault();
        if (e.key === "Home") switchTab("register", true);
        else if (e.key === "End") switchTab("lookup", true);
        else switchTab(state.activeTab === "register" ? "lookup" : "register", true);
      }
    };
    tabReg.addEventListener("keydown", onKeyDown);
    tabLookup.addEventListener("keydown", onKeyDown);
  }

  // ==========================================================================
  // 6. Dev Mock Local Fallback (CHỈ hoạt động trên localhost?mock=1)
  // ==========================================================================

  function buildClientMockQrString(orderCode, amount, accNo, desc) {
    const tlv = (id, val) => `${id}${String(val.length).padStart(2, "0")}${val}`;
    const bankInfo = tlv("00", "970422") + tlv("01", accNo);
    const merchantAcc = tlv("00", "A000000727") + tlv("01", bankInfo) + tlv("02", "QRIBFTTA");
    const payload =
      tlv("00", "01") +
      tlv("01", "12") +
      tlv("38", merchantAcc) +
      tlv("53", "704") +
      tlv("54", String(amount)) +
      tlv("58", "VN") +
      tlv("62", tlv("08", desc)) +
      "6304";
    let crc = 0xffff;
    for (let i = 0; i < payload.length; i++) {
      crc ^= payload.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) {
        crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
      }
    }
    return payload + crc.toString(16).toUpperCase().padStart(4, "0");
  }

  function readMockStore() {
    if (!IS_DEV_MOCK) return [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.MOCK_DB);
      if (raw) return JSON.parse(raw);
    } catch {}
    // Dữ liệu mẫu kiểm thử sẵn cho số 0398528193 ở chế độ localhost?mock=1
    const now = Date.now();
    const seeded = [
      {
        orderCode: 2612100001,
        fullName: "Nguyễn Thị Thanh Thủy",
        normalizedName: "nguyen thi thanh thuy",
        birthYear: 1968,
        phone: "0398528193",
        amountVnd: 50000,
        status: "PAID",
        busNumber: "Xe 01",
        seatNote: "Hàng ghế đầu",
        qrCode: buildClientMockQrString(2612100001, 50000, "VQRQ12100001", "XE TT 2612100001"),
        vaAccountNumber: "VQRQ12100001",
        vaAccountName: "DOAN TTNPT TRUC LAM TAY THIEN (TEST)",
        vaBin: "970422",
        vaBankName: "MB Bank (Quân Đội) — Dữ liệu thử nghiệm",
        transferDescription: "XE TT 2612100001",
        paidAmountVnd: 50000,
        paidAt: new Date(now - 3600 * 1000).toISOString(),
        expiresAt: new Date(now + 47 * 3600 * 1000).toISOString(),
        createdAt: new Date(now - 3900 * 1000).toISOString(),
      },
      {
        orderCode: 2612100002,
        fullName: "Trần Văn Minh",
        normalizedName: "tran van minh",
        birthYear: 1965,
        phone: "0398528193",
        amountVnd: 50000,
        status: "EXPIRED",
        busNumber: null,
        seatNote: null,
        qrCode: buildClientMockQrString(2612100002, 50000, "VQRQ12100002", "XE TT 2612100002"),
        vaAccountNumber: "VQRQ12100002",
        vaAccountName: "DOAN TTNPT TRUC LAM TAY THIEN (TEST)",
        vaBin: "970422",
        vaBankName: "MB Bank (Quân Đội) — Dữ liệu thử nghiệm",
        transferDescription: "XE TT 2612100002",
        paidAmountVnd: null,
        paidAt: null,
        expiresAt: new Date(now - 600 * 1000).toISOString(),
        createdAt: new Date(now - 49 * 3600 * 1000).toISOString(),
      },
    ];
    writeMockStore(seeded);
    return seeded;
  }

  function writeMockStore(list) {
    if (!IS_DEV_MOCK) return;
    try {
      localStorage.setItem(STORAGE_KEYS.MOCK_DB, JSON.stringify(list));
    } catch {}
  }

  // ==========================================================================
  // 7. API Layer (Real Cloudflare Worker + Safe Local Mock Fallback in Dev Mode)
  // ==========================================================================

  async function apiRegister(payload) {
    // Chế độ xem trước tĩnh trên GitHub Pages: xử lý trực tiếp bằng localStorage, không gọi /api/* (0 lỗi 404)
    const store = readMockStore();
    const normName = normalizeNameClient(payload.fullName);
    const existing = store.find(
      (r) =>
        r.phone === payload.phone &&
        r.normalizedName === normName &&
        (r.status === "PAID" || r.status === "MANUAL_PAID" || r.status === "PENDING")
    );
    if (existing) {
      return {
        ok: true,
        existing: true,
        message:
          existing.status === "PENDING"
            ? "Phật tử này đã có mã QR đang còn hạn — mở lại mã cũ."
            : "Phật tử này đã hoàn tất đăng ký trước đó.",
        registration: existing,
      };
    }

    const orderCode = 2612000000 + Math.floor(100000 + Math.random() * 899999);
    const accNo = `VQRQ${String(orderCode).slice(-8)}`;
    const desc = `XE TT ${orderCode}`;
    const nowMs = Date.now();
    const reg = {
      orderCode,
      fullName: payload.fullName,
      normalizedName: normName,
      birthYear: payload.birthYear,
      phone: payload.phone,
      amountVnd: state.event.feeVnd,
      status: "PENDING",
      busNumber: null,
      seatNote: null,
      qrCode: buildClientMockQrString(orderCode, state.event.feeVnd, accNo, desc),
      vaAccountNumber: accNo,
      vaAccountName: "DOAN TTNPT TRUC LAM TAY THIEN (TEST)",
      vaBin: "970422",
      vaBankName: "MB Bank (Quân Đội) — Chế độ thử nghiệm",
      transferDescription: desc,
      paidAmountVnd: null,
      paidAt: null,
      expiresAt: new Date(nowMs + 48 * 3600 * 1000).toISOString(),
      createdAt: new Date(nowMs).toISOString(),
    };
    store.unshift(reg);
    writeMockStore(store);
    return { ok: true, existing: false, registration: reg };
  }

  async function apiStatus(orderCode) {
    const store = readMockStore();
    const found = store.find((r) => Number(r.orderCode) === Number(orderCode));
    if (!found) return { ok: false, error: "Không tìm thấy mã đơn." };
    return { ok: true, registration: found };
  }

  async function apiLookup(phone) {
    const store = readMockStore();
    const list = store.filter((r) => r.phone === phone);
    return { ok: true, phone, registrations: list };
  }

  async function apiDevSimulatePaid(orderCode) {
    const store = readMockStore();
    const idx = store.findIndex((r) => Number(r.orderCode) === Number(orderCode));
    if (idx !== -1) {
      store[idx] = {
        ...store[idx],
        status: "PAID",
        paidAmountVnd: store[idx].amountVnd,
        paidAt: new Date().toISOString(),
      };
      writeMockStore(store);
      return { ok: true, registration: store[idx] };
    }
    return { ok: false };
  }

  // ==========================================================================
  // 8. Temple Bell Sound (Web Audio API wrapped safely in try/catch)
  // ==========================================================================

  function playZenBellChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.22, now + 0.03);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);
      master.connect(ctx.destination);

      // Âm chuông ấm nhẹ (fundamental 528Hz + harmonic 1056Hz)
      const freqs = [528, 1056, 1584];
      const gains = [0.7, 0.22, 0.08];

      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f, now);
        g.gain.setValueAtTime(gains[idx], now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + (idx === 0 ? 2.4 : 1.1));
        osc.connect(g);
        g.connect(master);
        osc.start(now);
        osc.stop(now + 2.5);
      });

      setTimeout(() => {
        try {
          ctx.close();
        } catch {}
      }, 2800);
    } catch {
      // Bỏ qua an toàn nếu trình duyệt chặn tự phát âm thanh
    }
  }

  // ==========================================================================
  // 9. Registration Views: Form <-> QR Screen <-> Confirmed Electronic Pass
  // ==========================================================================

  function stopPollingAndCountdown() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
  }

  function showSubView(viewName) {
    $("view-form").hidden = viewName !== "form";
    $("view-qr").hidden = viewName !== "qr";
    $("view-confirmed").hidden = viewName !== "confirmed";
    if (viewName !== "qr") {
      $("qr-save-fallback").hidden = true;
    }
    if (viewName !== "confirmed") {
      $("pass-save-fallback").hidden = true;
    }
  }

  function saveActiveOrderCode(orderCode) {
    try {
      if (orderCode) localStorage.setItem(STORAGE_KEYS.ACTIVE_ORDER, String(orderCode));
      else localStorage.removeItem(STORAGE_KEYS.ACTIVE_ORDER);
    } catch {}
  }

  function drawPayosQrCanvas(qrString) {
    const canvas = $("qr-canvas");
    if (!canvas || !qrString) return;
    if (window.QRCode && typeof window.QRCode.toCanvas === "function") {
      window.QRCode.toCanvas(
        canvas,
        qrString,
        {
          width: 260,
          margin: 2,
          errorCorrectionLevel: "M",
          color: {
            dark: "#141210",
            light: "#FFFFFF",
          },
        },
        (err) => {
          if (err) {
            console.error("QRCode render error:", err);
            showAlert("Không vẽ được mã QR trên thiết bị này. Cô chú vui lòng chuyển khoản theo số tài khoản bên dưới.", "error");
          }
        }
      );
    } else {
      showAlert("Thư viện mã QR chưa tải xong. Cô chú vui lòng tải lại trang hoặc chuyển khoản thủ công theo thông tin bên dưới.", "error");
    }
  }

  function startCountdown(expiresAtIso) {
    if (state.countdownTimer) clearInterval(state.countdownTimer);
    const el = $("qr-countdown");
    const targetMs = Date.parse(expiresAtIso);

    const update = () => {
      const left = targetMs - Date.now();
      if (el) el.textContent = formatRemainingMs(left);
      if (left <= 0) {
        stopPollingAndCountdown();
        showAlert(
          "Đơn đăng ký này đã quá hạn 48 giờ giữ chỗ. Cô chú vui lòng bấm Quay lại để đăng ký đơn mới.",
          "error"
        );
      }
    };
    update();
    state.countdownTimer = setInterval(update, 1000);
  }

  function startPaymentPolling(orderCode) {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollStartedAt = Date.now();

    const pollingText = $("polling-text");
    const MAX_POLL_MS = 15 * 60 * 1000; // Tự dừng sau 15 phút theo SPEC

    if (pollingText) {
      pollingText.textContent = "Hệ thống đang tự động kiểm tra giao dịch mỗi 4 giây…";
    }

    state.pollTimer = setInterval(async () => {
      if (document.hidden) return;
      if (Date.now() - state.pollStartedAt >= MAX_POLL_MS) {
        clearInterval(state.pollTimer);
        state.pollTimer = null;
        if (pollingText) {
          pollingText.textContent = "Đã tạm dừng tự kiểm tra sau 15 phút. Bấm «Kiểm tra lại» sau khi chuyển khoản.";
        }
        return;
      }
      await checkOrderStatusOnce(orderCode, false);
    }, 4000);
  }

  async function checkOrderStatusOnce(orderCode, isManualClick) {
    const btnRecheck = $("btn-recheck-status");
    const pollingText = $("polling-text");
    if (isManualClick && btnRecheck) {
      btnRecheck.disabled = true;
      btnRecheck.textContent = "Đang kiểm tra…";
    }

    const res = await apiStatus(orderCode);

    if (isManualClick && btnRecheck) {
      btnRecheck.disabled = false;
      btnRecheck.textContent = "Kiểm tra lại";
    }

    if (!res.ok || !res.registration) {
      if (isManualClick) {
        showAlert(res.error || "Chưa kiểm tra được trạng thái đơn.", "error");
      }
      return;
    }

    const reg = res.registration;
    state.currentReg = reg;

    if (reg.status === "PAID" || reg.status === "MANUAL_PAID") {
      const shouldChime = state.lastBellOrderCode !== reg.orderCode;
      state.lastBellOrderCode = reg.orderCode;
      stopPollingAndCountdown();
      if (shouldChime) playZenBellChime();
      renderConfirmedView(reg);
      showAlert("Đã nhận chuyển khoản thành công! Dưới đây là thẻ xác nhận điện tử của cô chú.", "ok");
      return;
    }

    if (reg.status === "EXPIRED" || reg.status === "CANCELLED") {
      stopPollingAndCountdown();
      showAlert("Đơn này đã quá hạn 48 giờ hoặc đã hủy. Cô chú vui lòng đăng ký lại.", "error");
      if (pollingText) pollingText.textContent = "Đơn đã hết hạn 48 giờ.";
      return;
    }

    if (isManualClick) {
      showAlert("Hệ thống chưa ghi nhận tiền về cho đơn này. Nếu vừa chuyển khoản, vui lòng chờ thêm 10 giây rồi bấm kiểm tra lại.", "info");
      if (!state.pollTimer) {
        startPaymentPolling(orderCode);
      }
    }
  }

  function renderQrView(reg) {
    state.currentReg = reg;
    saveActiveOrderCode(reg.orderCode);
    switchTab("register");
    showSubView("qr");

    $("qr-person-name").textContent = reg.fullName;
    $("qr-person-birth").textContent = String(reg.birthYear);
    $("qr-person-phone").textContent = reg.phone;
    $("qr-order-code").textContent = String(reg.orderCode);

    $("tf-bank").textContent = reg.vaBankName || "Ngân hàng liên kết payOS";
    $("tf-account").textContent = reg.vaAccountNumber || "—";
    $("tf-account-name").textContent = reg.vaAccountName || "—";
    $("tf-amount").textContent = formatVnd(reg.amountVnd);
    $("tf-desc").textContent = reg.transferDescription || `XE TT ${reg.orderCode}`;

    drawPayosQrCanvas(reg.qrCode);
    startCountdown(reg.expiresAt);
    startPaymentPolling(reg.orderCode);

    // Nút giả lập payOS CHỈ hiện khi localhost/127.0.0.1 VÀ ?mock=1
    const devBox = $("dev-mock-box");
    if (devBox) devBox.hidden = !IS_DEV_MOCK;

    $("view-qr").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderConfirmedView(reg) {
    state.currentReg = reg;
    saveActiveOrderCode(reg.orderCode);
    stopPollingAndCountdown();
    switchTab("register");
    showSubView("confirmed");

    const ev = state.event;
    $("pass-event-title").textContent = ev.title;
    $("pass-fullname").textContent = reg.fullName;
    $("pass-birthyear").textContent = String(reg.birthYear);
    $("pass-phone").textContent = reg.phone;
    $("pass-ordercode").textContent = String(reg.orderCode);
    $("pass-date").textContent = ev.eventDateLabel;
    $("pass-depart").textContent = `${ev.departTime} · ${ev.departLocation.split("(")[0].trim()}`;
    $("pass-return").textContent = `${ev.returnTime} · ${ev.returnLocation}`;
    $("pass-amount").textContent = formatVnd(reg.paidAmountVnd || reg.amountVnd);

    const busEl = $("pass-bus-number");
    if (reg.busNumber) {
      busEl.textContent = reg.seatNote ? `${reg.busNumber} (${reg.seatNote})` : reg.busNumber;
    } else {
      busEl.textContent = "Đang chờ Ban Điều Hành phân xe";
    }

    const passCard = $("view-confirmed");
    const seal = $("temple-seal");
    if (passCard) {
      passCard.classList.remove("is-sheen");
      void passCard.offsetWidth;
      passCard.classList.add("is-sheen");
    }
    if (seal) {
      seal.classList.remove("is-stamped");
      void seal.offsetWidth;
      seal.classList.add("is-stamped");
    }

    $("view-confirmed").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ==========================================================================
  // 10. Copy & PNG Export (with Zalo/iOS fallback)
  // ==========================================================================

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  function isLikelyZaloOrIosWebView() {
    const ua = navigator.userAgent || "";
    return /Zalo|FBAN|FBAV|Line|iPhone|iPad|iPod/i.test(ua);
  }

  function triggerPngDownloadOrFallback(dataUrl, filename, fallbackBoxId, fallbackImgId) {
    const fallbackBox = $(fallbackBoxId);
    const fallbackImg = $(fallbackImgId);

    // Luôn cố gắng tải trực tiếp bằng thẻ a.download
    try {
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {}

    // Trên Zalo/iOS WebView, a.download thường bị chặn âm thầm -> hiện luôn ảnh để giữ tay lưu
    if (fallbackBox && fallbackImg) {
      fallbackImg.src = dataUrl;
      if (isLikelyZaloOrIosWebView()) {
        fallbackBox.hidden = false;
        fallbackBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }

  function buildQrExportDataUrl(reg) {
    const qrCanvas = $("qr-canvas");
    const out = document.createElement("canvas");
    out.width = 760;
    out.height = 1040;
    const ctx = out.getContext("2d");

    // Nền trắng tinh khiết + viền rõ
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, out.width, out.height);

    ctx.strokeStyle = "#E5DDD0";
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, out.width - 40, out.height - 40);

    // Tiêu đề
    ctx.fillStyle = "#1B1814";
    ctx.textAlign = "center";
    ctx.font = "600 32px Georgia, serif";
    ctx.fillText(state.event.title, out.width / 2, 86);

    ctx.fillStyle = "#9A550A";
    ctx.font = "600 22px sans-serif";
    ctx.fillText(state.event.eventDateLabel, out.width / 2, 126);

    // Mã QR sắc nét căn giữa với viền trắng rộng
    const qrSize = 480;
    const qrX = (out.width - qrSize) / 2;
    const qrY = 160;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
    ctx.imageSmoothingEnabled = true;

    // Thông tin chuyển khoản bên dưới mã QR
    ctx.fillStyle = "#1B1814";
    ctx.font = "700 32px monospace";
    ctx.fillText(formatVnd(reg.amountVnd), out.width / 2, 696);

    ctx.fillStyle = "#4A433B";
    ctx.font = "500 23px sans-serif";
    ctx.fillText(`Phật tử: ${reg.fullName} (${reg.birthYear})`, out.width / 2, 744);
    ctx.fillText(`Ngân hàng: ${reg.vaBankName || "payOS VA"}`, out.width / 2, 788);

    ctx.fillStyle = "#1B1814";
    ctx.font = "700 26px monospace";
    ctx.fillText(`STK: ${reg.vaAccountNumber || ""}`, out.width / 2, 836);
    ctx.fillText(`ND: ${reg.transferDescription || ""}`, out.width / 2, 878);

    ctx.fillStyle = "#6E665B";
    ctx.font = "400 20px sans-serif";
    ctx.fillText(`Mã đơn: ${reg.orderCode} · Hỗ trợ: ${state.event.contactPhoneDisplay} (${state.event.contactShortName})`, out.width / 2, 956);

    return out.toDataURL("image/png");
  }

  function buildConfirmationPassDataUrl(reg) {
    const out = document.createElement("canvas");
    out.width = 800;
    out.height = 1080;
    const ctx = out.getContext("2d");

    // Nền giấy dó ấm sang trọng, rõ nét trên mọi màn hình
    ctx.fillStyle = "#FAF8F4";
    ctx.fillRect(0, 0, out.width, out.height);

    // Khung Ấn Chỉ viền vàng hổ phách mảnh + 4 dấu căn góc (+)
    ctx.strokeStyle = "#D48622";
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 28, out.width - 56, out.height - 56);

    ctx.strokeStyle = "#C47D1E";
    ctx.lineWidth = 2;
    [
      [48, 48],
      [out.width - 48, 48],
      [48, out.height - 48],
      [out.width - 48, out.height - 48],
    ].forEach(([cx, cy]) => {
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy);
      ctx.lineTo(cx + 8, cy);
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx, cy + 8);
      ctx.stroke();
    });

    // Biểu tượng lá Bồ Đề vàng đặc bên trái
    if (typeof Path2D !== "undefined") {
      ctx.save();
      ctx.translate(64, 70);
      ctx.scale(0.55, 0.55);
      ctx.fillStyle = "#E89A3C";
      ctx.fill(new Path2D(BODHI_PATH));
      ctx.restore();
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "#9A550A";
    ctx.font = "600 20px monospace";
    ctx.fillText("ẤN CHỈ HÀNH HƯƠNG", 112, 102);

    ctx.fillStyle = "#1B1814";
    ctx.font = "600 36px Georgia, serif";
    ctx.fillText("Thẻ xác nhận lên xe", 64, 158);

    ctx.fillStyle = "#5A5248";
    ctx.font = "500 22px sans-serif";
    ctx.fillText(state.event.title, 64, 196);

    // Con Dấu Triện Chu Sa ở góc phải trên
    ctx.save();
    ctx.translate(out.width - 134, 134);
    ctx.rotate(-0.17);
    ctx.fillStyle = "rgba(181, 56, 39, 0.10)";
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#B53827";
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (typeof Path2D !== "undefined") {
      ctx.save();
      ctx.translate(-12, -40);
      ctx.scale(0.38, 0.38);
      ctx.fillStyle = "#B53827";
      ctx.fill(new Path2D(BODHI_PATH));
      ctx.restore();
    }
    ctx.fillStyle = "#B53827";
    ctx.textAlign = "center";
    ctx.font = "700 14px sans-serif";
    ctx.fillText("ĐÃ XÁC NHẬN", 0, 22);
    ctx.restore();

    // Khung Số xe nổi bật
    ctx.fillStyle = "#F3E8D4";
    ctx.fillRect(64, 238, out.width - 128, 96);
    ctx.strokeStyle = "#D48622";
    ctx.lineWidth = 2;
    ctx.strokeRect(64, 238, out.width - 128, 96);

    ctx.textAlign = "center";
    ctx.fillStyle = "#6E522A";
    ctx.font = "600 19px sans-serif";
    ctx.fillText("SỐ XE PHÂN CÔNG", out.width / 2, 272);

    ctx.fillStyle = "#9A550A";
    ctx.font = "700 28px sans-serif";
    const busText = reg.busNumber
      ? (reg.seatNote ? `${reg.busNumber} (${reg.seatNote})` : reg.busNumber)
      : "Ban Điều Hành sẽ cập nhật trước ngày lễ";
    ctx.fillText(busText, out.width / 2, 312);

    // Đường xé răng cưa + 2 vết khuyết mép vé
    const tearY = 378;
    ctx.strokeStyle = "#CBBFA9";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(54, tearY);
    ctx.lineTo(out.width - 54, tearY);
    ctx.stroke();
    ctx.setLineDash([]);

    [28, out.width - 28].forEach((nx) => {
      ctx.fillStyle = "#FAF8F4";
      ctx.beginPath();
      ctx.arc(nx, tearY, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#D48622";
      ctx.lineWidth = 3;
      ctx.stroke();
    });

    // Danh sách chi tiết
    const rows = [
      ["Phật tử", reg.fullName],
      ["Năm sinh · SĐT", `${reg.birthYear} · ${reg.phone}`],
      ["Mã đơn", String(reg.orderCode)],
      ["Ngày lễ", state.event.eventDateLabel],
      ["Giờ đi", `${state.event.departTime} · Cổng Đông CV Hòa Bình`],
      ["Giờ về", `${state.event.returnTime} · Bãi xe Thiền Viện`],
      ["Lệ phí đã nhận", formatVnd(reg.paidAmountVnd || reg.amountVnd)],
    ];

    let y = 448;
    rows.forEach(([label, val]) => {
      ctx.textAlign = "left";
      ctx.fillStyle = "#6E665B";
      ctx.font = "500 22px sans-serif";
      ctx.fillText(label, 68, y);

      ctx.textAlign = "right";
      ctx.fillStyle = "#1B1814";
      ctx.font = "700 23px sans-serif";
      ctx.fillText(val, out.width - 68, y);

      ctx.strokeStyle = "#E6DFD3";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(68, y + 22);
      ctx.lineTo(out.width - 68, y + 22);
      ctx.stroke();

      y += 72;
    });

    ctx.textAlign = "center";
    ctx.fillStyle = "#6E665B";
    ctx.font = "500 20px sans-serif";
    ctx.fillText(
      `Liên hệ Ban Điều Hành: ${state.event.contactPhoneDisplay} (${state.event.contactShortName})`,
      out.width / 2,
      1006
    );

    return out.toDataURL("image/png");
  }

  // ==========================================================================
  // 11. Form Handling & Validation (editorial-service-booking patterns)
  // ==========================================================================

  function clearFieldErrors() {
    ["fullName", "birthYear", "phone", "commitDepart", "commitReturn"].forEach((key) => {
      const errEl = $(`err-${key}`);
      if (errEl) {
        errEl.hidden = true;
        errEl.textContent = "";
      }
    });
    ["input-fullname", "input-birthyear", "input-phone"].forEach((id) => {
      const inp = $(id);
      if (inp) inp.removeAttribute("aria-invalid");
    });
  }

  function setFieldError(fieldKey, message) {
    const errEl = $(`err-${fieldKey}`);
    if (errEl) {
      errEl.textContent = message;
      errEl.hidden = false;
    }
    const inputMap = {
      fullName: "input-fullname",
      birthYear: "input-birthyear",
      phone: "input-phone",
      commitDepart: "check-depart",
      commitReturn: "check-return",
    };
    const target = $(inputMap[fieldKey]);
    if (target) {
      target.setAttribute("aria-invalid", "true");
      target.focus();
    }
  }

  function initRegisterForm() {
    const form = $("register-form");
    const submitBtn = $("btn-submit-register");
    const submitLabel = submitBtn.querySelector(".btn-label");

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (state.isSubmitting) return;

      clearFieldErrors();
      showAlert("");

      const fullName = $("input-fullname").value.trim().replace(/\s+/g, " ");
      const birthYearRaw = $("input-birthyear").value.trim();
      const birthYear = Number(birthYearRaw);
      const phoneRaw = $("input-phone").value.trim();
      const phone = normalizePhoneClient(phoneRaw);
      const commitDepart = $("check-depart").checked;
      const commitReturn = $("check-return").checked;
      const currentYear = new Date().getFullYear();

      if (fullName.length < 2) {
        setFieldError("fullName", "Vui lòng nhập đầy đủ Họ và tên của Phật tử.");
        return;
      }
      if (!/^\d{4}$/.test(birthYearRaw) || birthYear < 1920 || birthYear > currentYear) {
        setFieldError("birthYear", `Vui lòng nhập Năm sinh gồm 4 chữ số (1920 – ${currentYear}).`);
        return;
      }
      if (!phone) {
        setFieldError("phone", "Vui lòng nhập đúng Số điện thoại di động 10 số (ví dụ: 0398528193).");
        return;
      }
      if (!commitDepart) {
        setFieldError("commitDepart", "Vui lòng bấm chọn cam kết có mặt đúng giờ đi.");
        return;
      }
      if (!commitReturn) {
        setFieldError("commitReturn", "Vui lòng bấm chọn cam kết giờ về và quy định lệ phí.");
        return;
      }

      // Lưu SĐT để thuận tiện khi đăng ký hộ người thân / tra cứu
      try {
        localStorage.setItem(STORAGE_KEYS.LAST_PHONE, phone);
      } catch {}

      state.isSubmitting = true;
      submitBtn.disabled = true;
      const prevLabel = submitLabel.textContent;
      submitLabel.textContent = "Đang tạo mã QR payOS…";

      const result = await apiRegister({
        fullName,
        birthYear,
        phone,
        commitDepart,
        commitReturn,
      });

      state.isSubmitting = false;
      submitBtn.disabled = false;
      submitLabel.textContent = prevLabel;

      if (!result.ok || !result.registration) {
        if (result.field) {
          setFieldError(result.field, result.error || "Thông tin chưa hợp lệ.");
        } else {
          showAlert(result.error || "Không thể tạo mã thanh toán. Vui lòng thử lại.", "error");
        }
        return;
      }

      const reg = result.registration;
      if (result.existing && result.message) {
        showAlert(result.message, "info");
      }

      if (reg.status === "PAID" || reg.status === "MANUAL_PAID") {
        state.lastBellOrderCode = reg.orderCode;
        renderConfirmedView(reg);
      } else {
        renderQrView(reg);
      }
    });

    // Nút sao chép từng trường trên màn hình QR
    document.querySelectorAll(".copy-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        let value = "";
        const targetId = btn.getAttribute("data-copy-target");
        const rawMode = btn.getAttribute("data-copy-raw");
        if (rawMode === "amount" && state.currentReg) {
          value = String(state.currentReg.amountVnd);
        } else if (targetId) {
          value = ($(targetId)?.textContent || "").trim();
        }
        if (!value) return;

        const ok = await copyToClipboard(value);
        if (ok) {
          const orig = btn.textContent;
          btn.textContent = "Đã chép ✓";
          btn.classList.add("is-copied");
          setTimeout(() => {
            btn.textContent = orig;
            btn.classList.remove("is-copied");
          }, 2000);
        } else {
          showAlert("Thiết bị không hỗ trợ sao chép tự động. Cô chú vui lòng chạm giữ trực tiếp vào dòng thông tin.", "info");
        }
      });
    });

    $("btn-download-qr").addEventListener("click", () => {
      if (!state.currentReg) return;
      const url = buildQrExportDataUrl(state.currentReg);
      triggerPngDownloadOrFallback(
        url,
        `QR-TayThien-${state.currentReg.orderCode}.png`,
        "qr-save-fallback",
        "qr-fallback-img"
      );
    });

    $("btn-close-qr-fallback").addEventListener("click", () => {
      $("qr-save-fallback").hidden = true;
    });

    $("btn-download-pass").addEventListener("click", () => {
      if (!state.currentReg) return;
      const url = buildConfirmationPassDataUrl(state.currentReg);
      triggerPngDownloadOrFallback(
        url,
        `TheXacNhan-TayThien-${state.currentReg.orderCode}.png`,
        "pass-save-fallback",
        "pass-fallback-img"
      );
    });

    $("btn-close-pass-fallback").addEventListener("click", () => {
      $("pass-save-fallback").hidden = true;
    });

    $("btn-recheck-status").addEventListener("click", () => {
      if (!state.currentReg) return;
      checkOrderStatusOnce(state.currentReg.orderCode, true);
    });

    $("btn-back-to-form").addEventListener("click", () => {
      stopPollingAndCountdown();
      saveActiveOrderCode(null);
      showAlert("");
      showSubView("form");
    });

    $("btn-register-family").addEventListener("click", () => {
      stopPollingAndCountdown();
      saveActiveOrderCode(null);
      showAlert("");
      // Giữ nguyên SĐT để tiện đăng ký hộ người thân, xóa họ tên & năm sinh
      const lastPhone = state.currentReg?.phone || $("input-phone").value;
      $("input-fullname").value = "";
      $("input-birthyear").value = "";
      $("input-phone").value = lastPhone;
      $("check-depart").checked = false;
      $("check-return").checked = false;
      clearFieldErrors();
      showSubView("form");
      $("input-fullname").focus();
    });

    // Nút giả lập payOS xác nhận 50.000đ (CHỈ tồn tại trong localhost?mock=1)
    const devBtn = $("btn-dev-simulate-paid");
    if (devBtn) {
      devBtn.addEventListener("click", async () => {
        if (!IS_DEV_MOCK || !state.currentReg) return;
        devBtn.disabled = true;
        devBtn.textContent = "Đang giả lập payOS…";
        const res = await apiDevSimulatePaid(state.currentReg.orderCode);
        devBtn.disabled = false;
        devBtn.textContent = "Thử xác nhận 50.000đ (Xem Ấn Chỉ & Chuông)";
        if (res.ok && res.registration) {
          state.lastBellOrderCode = res.registration.orderCode;
          playZenBellChime();
          renderConfirmedView(res.registration);
          showAlert("Đã xác nhận mẫu 50.000đ! Bạn có thể bấm «Lưu thẻ xác nhận (PNG)» để xem thử file ảnh Ấn Chỉ.", "ok");
        }
      });
    }
  }

  // ==========================================================================
  // 12. Tab 2: Lookup & Bus Number
  // ==========================================================================

  function renderLookupResults(registrations, phone) {
    const container = $("lookup-results");
    container.textContent = "";

    if (!registrations || registrations.length === 0) {
      const empty = document.createElement("div");
      empty.className = "lookup-empty";
      empty.textContent = `Chưa tìm thấy đơn đăng ký nào gắn với số điện thoại ${phone} trong đợt lễ hiện tại.`;
      container.appendChild(empty);
      return;
    }

    registrations.forEach((reg) => {
      const card = document.createElement("article");
      card.className = "order-item";

      const head = document.createElement("div");
      head.className = "order-item-head";

      const left = document.createElement("div");
      const nameEl = document.createElement("h3");
      nameEl.className = "order-item-name";
      nameEl.textContent = reg.fullName;

      const metaEl = document.createElement("p");
      metaEl.className = "order-item-meta mono-num";
      metaEl.textContent = `SN ${reg.birthYear} · Mã đơn ${reg.orderCode}`;

      left.append(nameEl, metaEl);

      const badge = document.createElement("span");
      const isPaid = reg.status === "PAID" || reg.status === "MANUAL_PAID";
      const isPending = reg.status === "PENDING";

      if (isPaid) {
        badge.className = "status-pill status-pill--paid";
        badge.textContent = "Đã xác nhận";
      } else if (isPending) {
        badge.className = "status-pill status-pill--pending";
        badge.textContent = "Chờ chuyển khoản";
      } else {
        badge.className = "status-pill status-pill--expired";
        badge.textContent = "Quá hạn 48h";
      }

      head.append(left, badge);
      card.appendChild(head);

      if (isPaid) {
        const busBox = document.createElement("div");
        if (reg.busNumber) {
          busBox.className = "order-bus-tag";
          busBox.textContent = reg.seatNote
            ? `Số xe: ${reg.busNumber} — ${reg.seatNote}`
            : `Số xe: ${reg.busNumber}`;
        } else {
          busBox.className = "order-bus-tag order-bus-tag--pending-assign";
          busBox.textContent = "Số xe: Ban Điều Hành sẽ cập nhật trước ngày lễ";
        }
        card.appendChild(busBox);

        const actions = document.createElement("div");
        actions.className = "order-item-actions";
        const btnView = document.createElement("button");
        btnView.type = "button";
        btnView.className = "btn btn-secondary btn-sm";
        btnView.textContent = "Xem thẻ xác nhận";
        btnView.addEventListener("click", () => {
          state.lastBellOrderCode = reg.orderCode;
          showAlert("");
          renderConfirmedView(reg);
        });
        actions.appendChild(btnView);
        card.appendChild(actions);
      } else if (isPending) {
        const leftMs = Date.parse(reg.expiresAt) - Date.now();
        const note = document.createElement("p");
        note.className = "order-item-note";
        note.innerHTML = `Còn lại <strong class="mono-num hl-text">${formatRemainingMs(leftMs)}</strong> để hoàn tất chuyển khoản <span class="mono-num">${formatVnd(reg.amountVnd)}</span>.`;
        card.appendChild(note);

        const actions = document.createElement("div");
        actions.className = "order-item-actions";
        const btnQr = document.createElement("button");
        btnQr.type = "button";
        btnQr.className = "btn btn-primary btn-sm";
        btnQr.textContent = "Mở lại mã QR";
        btnQr.addEventListener("click", () => {
          showAlert("");
          renderQrView(reg);
        });
        actions.appendChild(btnQr);
        card.appendChild(actions);
      } else {
        const note = document.createElement("p");
        note.className = "order-item-note";
        note.textContent = "Đơn đã tự động hủy do quá 48 giờ chưa ghi nhận chuyển khoản.";
        card.appendChild(note);

        const actions = document.createElement("div");
        actions.className = "order-item-actions";
        const btnRedo = document.createElement("button");
        btnRedo.type = "button";
        btnRedo.className = "btn btn-secondary btn-sm";
        btnRedo.textContent = "Đăng ký lại";
        btnRedo.addEventListener("click", () => {
          showAlert("");
          $("input-fullname").value = reg.fullName;
          $("input-birthyear").value = String(reg.birthYear);
          $("input-phone").value = reg.phone;
          $("check-depart").checked = false;
          $("check-return").checked = false;
          clearFieldErrors();
          switchTab("register");
          showSubView("form");
          $("check-depart").focus();
        });
        actions.appendChild(btnRedo);
        card.appendChild(actions);
      }

      container.appendChild(card);
    });
  }

  function initLookupForm() {
    const form = $("lookup-form");
    const errEl = $("err-lookupPhone");
    const submitBtn = $("btn-lookup-submit");

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errEl.hidden = true;
      errEl.textContent = "";
      $("input-lookup-phone").removeAttribute("aria-invalid");

      const phone = normalizePhoneClient($("input-lookup-phone").value);
      if (!phone) {
        errEl.textContent = "Vui lòng nhập đúng Số điện thoại 10 chữ số (ví dụ: 0398528193).";
        errEl.hidden = false;
        $("input-lookup-phone").setAttribute("aria-invalid", "true");
        $("input-lookup-phone").focus();
        return;
      }

      try {
        localStorage.setItem(STORAGE_KEYS.LAST_PHONE, phone);
      } catch {}

      submitBtn.disabled = true;
      submitBtn.textContent = "Đang tìm…";

      const res = await apiLookup(phone);

      submitBtn.disabled = false;
      submitBtn.textContent = "Tra cứu";

      if (!res.ok) {
        errEl.textContent = res.error || "Không tra cứu được lúc này.";
        errEl.hidden = false;
        return;
      }

      renderLookupResults(res.registrations || [], phone);
    });
  }

  // ==========================================================================
  // 13. Restore Active Order on Reload (Zalo bank app switch recovery)
  // ==========================================================================

  async function restoreSessionOrderIfAny() {
    const params = new URLSearchParams(location.search);
    const paramOrder = params.get("orderCode");
    let orderCode = paramOrder;
    if (!orderCode) {
      try {
        orderCode = localStorage.getItem(STORAGE_KEYS.ACTIVE_ORDER);
      } catch {}
    }

    if (!orderCode || !/^\d+$/.test(orderCode)) return;

    const res = await apiStatus(Number(orderCode));
    if (!res.ok || !res.registration) {
      saveActiveOrderCode(null);
      return;
    }

    const reg = res.registration;
    if (reg.status === "PAID" || reg.status === "MANUAL_PAID") {
      state.lastBellOrderCode = reg.orderCode;
      renderConfirmedView(reg);
    } else if (reg.status === "PENDING") {
      renderQrView(reg);
    } else {
      saveActiveOrderCode(null);
    }
  }

  // ==========================================================================
  // Bootstrap
  // ==========================================================================

  document.addEventListener("DOMContentLoaded", async () => {
    initHeaderControls();
    initTabs();
    initIntroControls();
    initRegisterForm();
    initLookupForm();
    initHeroFallingLeaves();

    // Hiển thị tức thì nội dung; chỉ chạy hiệu ứng mở đầu 1 lần/phiên
    playIntro(false);

    // Tải thông tin đợt lễ từ D1 và khôi phục mã đơn nếu trình duyệt Zalo vừa reload
    await loadActiveEvent();
    await restoreSessionOrderIfAny();

    // Bản xem trước tĩnh giữ giao diện mở đầu tinh khiết (không hiện banner dev phía trên Form)
  });
})();
