/* ============================================================
   Trợ Lý Lâm Sàng & Dược Lý Y Khoa (CDSS) — Application Logic
   Phát triển bởi Dr Xuân Hạnh
   ============================================================ */

(() => {
  'use strict';

  // ==================== CONSTANTS & STORAGE KEYS ====================
  const STORAGE = {
    API_KEY: 'cdss_gemini_api_key',
    MODEL: 'cdss_gemini_model',
    SPEED_MODE: 'cdss_speed_mode',
    LIVE_GUIDELINES: 'cdss_live_guidelines',
    DISCOVERED_MODELS: 'cdss_discovered_models',
    RESOLVED_MODEL: 'cdss_resolved_model',
    HISTORY: 'cdss_case_history',
    FONT_SIZE: 'cdss_font_size'
  };

  const DEFAULT_MODEL = 'auto';
  const FREE_FALLBACK_CHAIN = [
    'gemini-flash-lite-latest',
    'gemini-flash-latest',
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-1.5-flash'
  ];
  const REQUEST_TIMEOUT_MS = 45000;
  const MAX_NETWORK_RETRIES = 2;
  const MAX_HISTORY_ITEMS = 50;
  const MAX_IMAGES = { consult: 4, drug: 3, disease: 3 };

  // ==================== APPLICATION STATE ====================
  const state = {
    activeTab: 'consult',
    lookupSubtab: 'drug',
    popFilters: {
      elderly: false,
      renal: false,
      hepatic: false
    },
    attachedImages: {
      consult: [],
      drug: [],
      disease: []
    },
    activeControllers: {
      consult: null,
      lookup: null
    },
    activeTimers: {
      consult: null,
      lookup: null
    },
    modelCooldownUntil: {}, // { [modelId]: timestampMs } — bỏ qua ngay model vừa báo 429/503/quá chậm trong 60s
    currentCase: null, // { id, timestamp, mode, modeLabel, patient, markdown, isUpdated }
    currentLookup: null, // { type, query, filters, markdown }
    deferredInstallPrompt: null,
    fontSize: 17
  };

  // ==================== DEMO CASES ====================
  const DEMO_CASES = {
    '1': {
      age: '68',
      gender: 'Nam',
      weight: '65',
      history: 'Tăng huyết áp 10 năm điều trị không đều',
      allergy: 'Chưa ghi nhận',
      symptoms:
        'Khó thở khi gắng sức tăng dần 2 tuần nay, khó thở khi nằm đầu thấp phải kê 2 gối, mệt mỏi, phù nhẹ 2 chi dưới ấn lõm. Huyết áp 150/90 mmHg, mạch 96 lần/phút, SpO2 94% khí phòng, nghe phổi có ran ẩm rải rác 2 đáy.',
      paraclinical:
        'X-quang ngực thẳng: bóng tim to (chỉ số tim/ngực > 0.55), sung huyết rốn phổi. NT-proBNP: 2.450 pg/mL (tăng cao). Creatinin huyết thanh: 118 µmol/L.'
    },
    '2': {
      age: '',
      gender: '',
      weight: '',
      history: '',
      allergy: '',
      symptoms: '',
      paraclinical: 'X-quang phổi mờ đáy phổi phải, tù góc sườn hoành'
    },
    '3': {
      age: '',
      gender: '',
      weight: '',
      history: '',
      allergy: '',
      symptoms: '',
      paraclinical: 'Siêu âm ổ bụng: gan thô, bờ không đều, tĩnh mạch cửa giãn 14mm, lách to'
    }
  };

  // ==================== DOM HELPERS ====================
  const $ = (id) => document.getElementById(id);

  function showToast(message, type = 'info') {
    const container = $('toast-container');
    if (!container) return;
    const colors = {
      success: 'bg-emerald-700 text-white border-emerald-800',
      error: 'bg-red-700 text-white border-red-800',
      warning: 'bg-amber-600 text-white border-amber-700',
      info: 'bg-[#0F4C81] text-white border-[#0A365C]'
    };
    const toast = document.createElement('div');
    toast.className = `toast-item px-4 py-3 rounded-xl shadow-lg border text-sm font-semibold max-w-sm ${colors[type] || colors.info}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 3200);
  }

  function formatDateTime(date = new Date()) {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(date);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==================== SETTINGS & API KEY MANAGEMENT (v2.0) ====================
  function cleanApiKey(raw) {
    return String(raw || '').replace(/\s+/g, '').trim();
  }

  function validateApiKeyFormat(key) {
    if (!key) {
      return 'Vui lòng dán chuỗi Gemini API Key vào ô phía trên.';
    }
    if (!key.startsWith('AIza')) {
      return 'Định dạng API Key chưa đúng: khóa Gemini chuẩn từ Google AI Studio luôn bắt đầu bằng chữ "AIza...". Hãy kiểm tra lại xem bạn có sao chép nhầm đoạn chữ khác không.';
    }
    if (key.length < 30) {
      return 'API Key bị thiếu ký tự (quá ngắn). Vui lòng quay lại Google AI Studio nhấn nút Copy để sao chép đầy đủ toàn bộ khóa.';
    }
    return null;
  }

  function sleepMs(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const id = setTimeout(resolve, ms);
      if (signal) {
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(id);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true }
        );
      }
    });
  }

  // Fetch tối ưu mạng di động 4G/5G: AbortController 45s + Tự động thử lại tối đa 2 lần khi rớt sóng chớp nhoáng
  async function fetchWithMobileRetry(url, fetchOptions, { timeoutMs = REQUEST_TIMEOUT_MS, maxRetries = MAX_NETWORK_RETRIES, signal = null, onRetry = null } = {}) {
    let lastError = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const localCtrl = new AbortController();
      let timedOut = false;
      const onParentAbort = () => localCtrl.abort();
      if (signal) {
        if (signal.aborted) localCtrl.abort();
        else signal.addEventListener('abort', onParentAbort, { once: true });
      }
      const timerId = setTimeout(() => {
        timedOut = true;
        localCtrl.abort();
      }, timeoutMs);

      try {
        const res = await fetch(url, { ...fetchOptions, signal: localCtrl.signal });
        clearTimeout(timerId);
        if (signal) signal.removeEventListener('abort', onParentAbort);
        return res;
      } catch (err) {
        clearTimeout(timerId);
        if (signal) signal.removeEventListener('abort', onParentAbort);

        if (signal?.aborted) throw err;

        if (timedOut) {
          const tErr = new Error(`Hết thời gian chờ phản hồi (${Math.round(timeoutMs / 1000)} giây) trên đường truyền hiện tại.`);
          tErr.isTimeout = true;
          tErr.status = 504;
          lastError = tErr;
        } else {
          const nErr = new Error(
            'Mạng 4G/5G hoặc Wi-Fi tạm gián đoạn không kết nối được tới máy chủ Google Gemini. Vui lòng kiểm tra sóng mạng và thử lại.'
          );
          nErr.isNetwork = true;
          lastError = nErr;
        }

        // Chỉ auto-retry trên lỗi rớt mạng chớp nhoáng (không retry thêm nếu đã hết 45s timeout)
        if (!timedOut && attempt < maxRetries) {
          if (onRetry) onRetry(attempt + 1, maxRetries);
          await sleepMs(850 * (attempt + 1), signal);
          continue;
        }
        throw lastError;
      }
    }
    throw lastError;
  }

  function updateNetworkStatusBadge(showNotify = false) {
    const badge = $('network-status-badge');
    const textEl = $('network-status-text');
    const online = navigator.onLine;
    if (badge && textEl) {
      if (online) {
        badge.classList.remove('offline');
        badge.classList.add('online');
        textEl.textContent = '✓ Sẵn sàng (Wi-Fi / 4G-5G)';
      } else {
        badge.classList.remove('online');
        badge.classList.add('offline');
        textEl.textContent = '📡 Đang Offline (Dùng được Tab 3)';
      }
    }
    if (showNotify) {
      showToast(
        online
          ? '✓ Đã kết nối lại mạng (Wi-Fi / 4G-5G) — sẵn sàng sử dụng AI!'
          : '📡 Đang mất mạng — Tab 3 (Tính toán & Thang điểm Lâm sàng) vẫn hoạt động 100% Offline!',
        online ? 'success' : 'warning'
      );
    }
  }

  function getApiKey() {
    return cleanApiKey(localStorage.getItem(STORAGE.API_KEY) || '');
  }

  function isLegacyRetiredModel(id) {
    return /^gemini-(1\.0|1\.5|2\.0|2\.5)-/i.test(String(id || ''));
  }

  function getModel() {
    const saved = localStorage.getItem(STORAGE.MODEL);
    if (!saved || isLegacyRetiredModel(saved)) {
      if (saved && isLegacyRetiredModel(saved)) {
        localStorage.setItem(STORAGE.MODEL, DEFAULT_MODEL);
        localStorage.removeItem(STORAGE.RESOLVED_MODEL);
      }
      return DEFAULT_MODEL;
    }
    return saved;
  }

  function getCachedDiscoveredModels() {
    try {
      const raw = localStorage.getItem(STORAGE.DISCOVERED_MODELS);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveDiscoveredModels(models) {
    try {
      localStorage.setItem(STORAGE.DISCOVERED_MODELS, JSON.stringify(models));
    } catch {
      // ignore storage quota errors
    }
  }

  function populateModelDropdown(models = [], selectedValue = null) {
    const sel = $('select-gemini-model');
    if (!sel) return;
    const targetVal = selectedValue !== null ? selectedValue : getModel();

    const options = [
      {
        id: 'auto',
        label: '✨ Tự động chọn Model miễn phí tốt nhất (Auto-Fallback)'
      }
    ];

    if (models.length > 0) {
      models.forEach((m) => {
        options.push({
          id: m.id,
          label: m.displayName && m.displayName !== m.id ? `${m.id} — ${m.displayName}` : m.id
        });
      });
    } else {
      options.push(
        { id: 'gemini-flash-lite-latest', label: 'gemini-flash-lite-latest (Siêu tốc, hạn mức cao)' },
        { id: 'gemini-flash-latest', label: 'gemini-flash-latest (Bản Flash mới nhất)' },
        { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Dự phòng)' },
        { id: 'gemini-2.0-flash', label: 'gemini-2.0-flash (Dự phòng)' },
        { id: 'gemini-1.5-flash', label: 'gemini-1.5-flash (Dự phòng)' }
      );
    }

    sel.innerHTML = options
      .map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`)
      .join('');

    if (options.some((o) => o.id === targetVal)) {
      sel.value = targetVal;
    } else {
      sel.value = 'auto';
    }
  }

  function updateApiStatusIndicator() {
    const dot = $('api-status-dot');
    const hasKey = Boolean(getApiKey());
    if (!dot) return;
    if (hasKey) {
      const activeModel = localStorage.getItem(STORAGE.RESOLVED_MODEL) || getModel();
      dot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-emerald-300/40 shrink-0';
      dot.title = `Đã cấu hình API Key (${activeModel})`;
    } else {
      dot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-amber-400/30 shrink-0';
      dot.title = 'Chưa cài đặt API Key';
    }
  }

  function openSettingsModal() {
    const modal = $('modal-settings');
    $('input-api-key').value = getApiKey();
    populateModelDropdown(getCachedDiscoveredModels(), getModel());
    const speedSel = $('select-speed-mode');
    if (speedSel) speedSel.value = localStorage.getItem(STORAGE.SPEED_MODE) || 'fast';
    const statusBox = $('settings-status-msg');
    statusBox.classList.add('hidden');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    $('input-api-key').focus();
  }

  function closeSettingsModal() {
    const modal = $('modal-settings');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function showSettingsStatus(msg, isError = false) {
    const box = $('settings-status-msg');
    box.textContent = msg;
    box.className = isError
      ? 'rounded-xl px-4 py-3 text-sm font-medium bg-red-50 text-red-800 border border-red-200'
      : 'rounded-xl px-4 py-3 text-sm font-medium bg-emerald-50 text-emerald-800 border border-emerald-200';
    box.classList.remove('hidden');
  }

  // ==================== GEMINI LIVE MODEL DISCOVERY & REST CLIENT ====================
  function rankGeminiModel(id) {
    const lower = id.toLowerCase();
    const speedMode = getSpeedMode();
    let score = 0;

    if (speedMode === 'deep') {
      if (lower === 'gemini-pro-latest') score += 210;
      else if (lower.includes('pro') && !lower.includes('exp') && !lower.includes('preview')) score += 175;
      else if (lower === 'gemini-flash-latest') score += 165;
      else if (lower.includes('flash') && !lower.includes('lite')) score += 150;
      else if (lower.includes('carbon') || lower.includes('neon') || lower.includes('argon')) score += 145;
      else if (lower.includes('flash-lite')) score += 130;
      else score += 90;
    } else {
      // Chế độ Nhanh (mặc định): ưu tiên gemini-flash-lite-latest & flash-lite (phản hồi ~4-8 giây, hạn mức miễn phí cao nhất, ít 429/503)
      if (lower === 'gemini-flash-lite-latest') score += 225;
      else if (lower === 'gemini-flash-latest') score += 210;
      else if (lower.includes('flash-lite') && !lower.includes('exp') && !lower.includes('preview')) score += 185;
      else if (lower.includes('flash-lite')) score += 170;
      else if (lower.includes('flash') && !lower.includes('lite') && !lower.includes('exp') && !lower.includes('preview')) score += 150;
      else if (lower.includes('hydrogen')) score += 145;
      else if (lower.includes('flash')) score += 135;
      else if (lower === 'gemini-pro-latest') score += 110;
      else if (lower.includes('pro') && !lower.includes('exp') && !lower.includes('preview')) score += 100;
      else if (lower.includes('carbon') || lower.includes('neon') || lower.includes('argon')) score += 95;
      else score += 70;
    }

    const verMatch = lower.match(/gemini-(\d+)(?:\.(\d+))?/);
    if (verMatch) {
      const major = parseInt(verMatch[1], 10) || 0;
      const minor = parseInt(verMatch[2] || '0', 10) || 0;
      score += major * 6 + minor;
    }

    if (isLegacyRetiredModel(lower)) score -= 240;
    if (lower.includes('exp')) score -= 18;
    if (lower.includes('preview')) score -= 8;
    if (/-\d{3}$/.test(lower) || /-\d{2}-\d{2}/.test(lower)) score -= 6;

    return score;
  }

  async function fetchAvailableGeminiModels(apiKey) {
    const key = cleanApiKey(apiKey);
    if (!key) {
      throw new Error('Bạn chưa nhập Gemini API Key.');
    }
    if (!navigator.onLine) {
      throw new Error('Thiết bị hiện đang mất kết nối mạng.');
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=100`;
    let response;
    try {
      response = await fetchWithMobileRetry(url, { method: 'GET' }, { timeoutMs: 25000, maxRetries: MAX_NETWORK_RETRIES });
    } catch {
      throw new Error('Không thể kết nối tới máy chủ Google Gemini để tải danh sách mô hình. Vui lòng kiểm tra sóng 4G/5G hoặc Wi-Fi.');
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const apiMsg = data?.error?.message || '';
      if (response.status === 400 && /API_KEY_INVALID|API key not valid/i.test(apiMsg)) {
        throw new Error('Gemini API Key không hợp lệ. Hãy kiểm tra xem bạn đã sao chép đủ ký tự khóa (bắt đầu bằng AIza...) tại Google AI Studio chưa.');
      }
      if (response.status === 401 || response.status === 403) {
        throw new Error('API Key không có quyền truy cập hoặc đã bị vô hiệu hóa tại Google AI Studio.');
      }
      throw new Error(`Không thể tải danh sách mô hình (Mã ${response.status})${apiMsg ? ': ' + apiMsg : ''}`);
    }

    const rawModels = Array.isArray(data?.models) ? data.models : [];
    const excludeRe = /(embedding|imagen|veo|tts|audio|image|live|robotics|computer-use|aqa|bisection|learnlm|gemma)/i;

    const compatible = rawModels
      .filter((m) => {
        const name = (m.name || '').replace(/^models\//, '');
        const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
        return (
          name.startsWith('gemini-') &&
          methods.includes('generateContent') &&
          !excludeRe.test(name)
        );
      })
      .map((m) => ({
        id: (m.name || '').replace(/^models\//, ''),
        displayName: m.displayName || ''
      }));

    compatible.sort((a, b) => rankGeminiModel(b.id) - rankGeminiModel(a.id));

    if (compatible.length > 0) {
      saveDiscoveredModels(compatible);
    }

    return compatible;
  }

  function isLiveGuidelinesEnabled() {
    const toggle = $('toggle-live-guidelines');
    return toggle ? toggle.checked : true;
  }

  function getSpeedMode() {
    return localStorage.getItem(STORAGE.SPEED_MODE) || 'fast';
  }

  function startRequestTimer(channel) {
    stopRequestTimer(channel);
    const start = performance.now();
    const timerEl = $(`${channel}-timer`);
    if (timerEl) timerEl.textContent = '0.0 giây';
    state.activeTimers[channel] = setInterval(() => {
      if (timerEl) timerEl.textContent = `${((performance.now() - start) / 1000).toFixed(1)} giây`;
    }, 100);
    return start;
  }

  function stopRequestTimer(channel) {
    if (state.activeTimers[channel]) {
      clearInterval(state.activeTimers[channel]);
      state.activeTimers[channel] = null;
    }
  }

  function abortActiveRequest(channel) {
    if (state.activeControllers[channel]) {
      state.activeControllers[channel].abort();
      state.activeControllers[channel] = null;
    }
    stopRequestTimer(channel);
  }

  function renderGroundingSources(containerId, sources, elapsedSec, usedWebSearch) {
    const el = $(containerId);
    if (!el) return;
    const unique = [];
    const seen = new Set();
    for (const s of sources || []) {
      if (s?.uri && !seen.has(s.uri)) {
        seen.add(s.uri);
        unique.push(s);
      }
    }

    const timeNote = elapsedSec
      ? `<span class="text-xs text-slate-500">⚡ Hoàn tất trong <strong>${elapsedSec} giây</strong>${usedWebSearch ? ' • Đã đối chiếu cập nhật Y Dược trực tuyến' : ''}</span>`
      : '';

    if (!unique.length) {
      if (timeNote) {
        el.classList.remove('hidden');
        el.innerHTML = `<div class="flex items-center justify-between flex-wrap gap-2">${timeNote}</div>`;
      } else {
        el.classList.add('hidden');
        el.innerHTML = '';
      }
      return;
    }

    el.classList.remove('hidden');
    el.innerHTML = `
      <div class="flex items-center justify-between flex-wrap gap-2 mb-2">
        <p class="font-bold text-[#0F4C81]">🌐 Nguồn cập nhật Y Dược &amp; Phác đồ trực tuyến:</p>
        ${timeNote}
      </div>
      <div class="flex flex-wrap gap-2">
        ${unique
          .slice(0, 8)
          .map(
            (s) =>
              `<a href="${escapeHtml(s.uri)}" target="_blank" rel="noopener noreferrer" class="source-chip">🔗 ${escapeHtml(s.title || s.uri)}</a>`
          )
          .join('')}
      </div>`;
  }

  // ==================== MULTIMODAL IMAGE ATTACHMENT (iOS / ANDROID / PC) ====================
  function isLikelyImageFile(file) {
    if (!file) return false;
    if (file.type && file.type.startsWith('image/')) return true;
    const name = String(file.name || '').toLowerCase();
    return /\.(jpe?g|png|webp|gif|heic|heif|bmp|avif)$/.test(name);
  }

  function guessMimeType(file) {
    if (file.type && file.type.startsWith('image/')) return file.type;
    const name = String(file.name || '').toLowerCase();
    if (name.endsWith('.png')) return 'image/png';
    if (name.endsWith('.webp')) return 'image/webp';
    if (name.endsWith('.heic')) return 'image/heic';
    if (name.endsWith('.heif')) return 'image/heif';
    return 'image/jpeg';
  }

  function readFileAsRawBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh.'));
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
        if (!base64) {
          reject(new Error('Dữ liệu ảnh trống.'));
          return;
        }
        resolve({
          mimeType: guessMimeType(file),
          base64,
          dataUrl,
          sizeKB: Math.round((base64.length * 3) / 4 / 1024)
        });
      };
      reader.readAsDataURL(file);
    });
  }

  function compressImageFile(file, maxDimension = 960, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        try {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          URL.revokeObjectURL(objectUrl);
          const base64 = dataUrl.split(',')[1];
          resolve({
            mimeType: 'image/jpeg',
            base64,
            dataUrl,
            sizeKB: Math.round((base64.length * 3) / 4 / 1024)
          });
        } catch {
          URL.revokeObjectURL(objectUrl);
          readFileAsRawBase64(file).then(resolve).catch(reject);
        }
      };
      img.onerror = () => {
        // iPhone HEIC/HEIF fallback: gửi nguyên bản base64 (Gemini hỗ trợ trực tiếp HEIC/HEIF)
        URL.revokeObjectURL(objectUrl);
        readFileAsRawBase64(file).then(resolve).catch(reject);
      };
      img.src = objectUrl;
    });
  }

  async function handleImageFiles(fileList, target) {
    const max = MAX_IMAGES[target] || 3;
    const current = state.attachedImages[target];
    const validFiles = Array.from(fileList || []).filter(isLikelyImageFile);

    if (!validFiles.length) {
      showToast('Vui lòng chọn đúng tệp hình ảnh (JPG, PNG, HEIC, WebP...).', 'warning');
      return;
    }

    const remaining = max - current.length;
    if (remaining <= 0) {
      showToast(`Đã đạt giới hạn tối đa ${max} ảnh. Hãy xóa bớt ảnh cũ trước khi thêm mới.`, 'warning');
      return;
    }

    const toProcess = validFiles.slice(0, remaining);
    if (validFiles.length > remaining) {
      showToast(`Chỉ giữ lại ${remaining} ảnh đầu tiên (tối đa ${max} ảnh).`, 'info');
    }

    let added = 0;
    for (const file of toProcess) {
      try {
        const processed = await compressImageFile(file);
        current.push({
          id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || `Ảnh ${current.length + 1}`,
          ...processed
        });
        added++;
      } catch (err) {
        showToast(`Không thể xử lý ảnh "${file.name || 'chụp'}": ${err.message}`, 'error');
      }
    }

    if (added > 0) {
      renderImagePreviews(target);
      if (target === 'consult') updateModeIndicator();
      showToast(`Đã thêm ${added} ảnh thành công!`, 'success');
    }
  }

  function clearAttachedImages(target) {
    state.attachedImages[target] = [];
    renderImagePreviews(target);
    if (target === 'consult') updateModeIndicator();
  }

  function renderImagePreviews(target) {
    const container = $(`${target}-image-preview`);
    if (!container) return;
    const list = state.attachedImages[target];
    if (!list.length) {
      container.classList.add('hidden');
      container.innerHTML = '';
      return;
    }

    container.classList.remove('hidden');
    const quickRunLabel =
      target === 'drug'
        ? '🔍 Tra cứu thuốc từ ảnh này ngay'
        : target === 'disease'
          ? '🩺 Tra cứu bệnh từ ảnh này ngay'
          : '✨ Phân tích & Hội chẩn ảnh này ngay';

    container.innerHTML =
      list
        .map(
          (img) => `
        <div class="img-thumb-card shadow-xs">
          <img src="${img.dataUrl}" alt="${escapeHtml(img.name)}" />
          <button type="button" data-remove-img="${escapeHtml(img.id)}" title="Xóa ảnh này" class="absolute top-1 right-1 w-6 h-6 rounded-full bg-red-600/90 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center shadow cursor-pointer">×</button>
          <div class="px-1.5 py-1 text-[11px] text-slate-600 truncate bg-white">${escapeHtml(img.name)} (${img.sizeKB} KB)</div>
        </div>`
        )
        .join('') +
      `<div class="col-span-full flex flex-wrap items-center justify-between gap-2 pt-1.5">
        <button type="button" data-quick-submit="${target}" class="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#0F4C81] to-[#0D9488] hover:opacity-95 text-white text-sm font-bold shadow-sm cursor-pointer transition">
          ${quickRunLabel}
        </button>
        ${
          list.length > 1
            ? `<button type="button" data-clear-imgs="${target}" class="text-xs text-red-600 hover:bg-red-50 px-2.5 py-2 rounded-lg font-semibold cursor-pointer">Xóa tất cả (${list.length})</button>`
            : ''
        }
      </div>`;

    container.querySelectorAll('[data-remove-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-remove-img');
        state.attachedImages[target] = state.attachedImages[target].filter((img) => img.id !== id);
        renderImagePreviews(target);
        if (target === 'consult') updateModeIndicator();
      });
    });

    const quickBtn = container.querySelector('[data-quick-submit]');
    if (quickBtn) {
      quickBtn.addEventListener('click', () => {
        const formId =
          target === 'drug'
            ? 'drug-lookup-form'
            : target === 'disease'
              ? 'disease-lookup-form'
              : 'consult-form';
        const formEl = $(formId);
        if (formEl) {
          if (typeof formEl.requestSubmit === 'function') formEl.requestSubmit();
          else formEl.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        }
      });
    }

    const clearBtn = container.querySelector('[data-clear-imgs]');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => clearAttachedImages(target));
    }
  }

  async function pasteImageFromClipboard(target) {
    if (!navigator.clipboard || !navigator.clipboard.read) {
      showToast('Hãy bấm Ctrl + V trên bàn phím, hoặc dùng nút Chọn ảnh / Chụp ảnh.', 'info');
      return;
    }
    try {
      const clipItems = await navigator.clipboard.read();
      const files = [];
      for (const item of clipItems) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          files.push(new File([blob], `anh-dan-${Date.now()}.png`, { type: imgType }));
        }
      }
      if (!files.length) {
        showToast('Không tìm thấy hình ảnh trong bộ nhớ tạm (Clipboard). Hãy copy ảnh trước!', 'warning');
        return;
      }
      await handleImageFiles(files, target);
    } catch {
      showToast('Trình duyệt chưa cấp quyền đọc Clipboard — bác hãy bấm trực tiếp Ctrl + V trên trang nhé!', 'info');
    }
  }

  function initDropZone(zoneId, target) {
    const zone = $(zoneId);
    if (!zone) return;
    ['dragenter', 'dragover'].forEach((evt) => {
      zone.addEventListener(evt, (e) => {
        e.preventDefault();
        zone.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      zone.addEventListener(evt, (e) => {
        e.preventDefault();
        zone.classList.remove('drag-over');
      });
    });
    zone.addEventListener('drop', (e) => {
      const files = e.dataTransfer?.files;
      if (files && files.length) handleImageFiles(files, target);
    });
  }

  function extractClipboardImages(clipboardData) {
    const files = [];
    if (clipboardData?.items) {
      for (const item of clipboardData.items) {
        if (item.type && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
    }
    if (!files.length && clipboardData?.files?.length) {
      for (const f of clipboardData.files) {
        if (isLikelyImageFile(f)) files.push(f);
      }
    }
    return files;
  }

  async function handleIosPasteBoxContent(box, target) {
    const imgs = Array.from(box.querySelectorAll('img'));
    const files = [];
    for (const imgEl of imgs) {
      const src = imgEl.getAttribute('src') || '';
      if (src.startsWith('data:image/') || src.startsWith('blob:')) {
        try {
          const res = await fetch(src);
          const blob = await res.blob();
          files.push(new File([blob], `iphone-dan-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' }));
        } catch {
          // ignore
        }
      }
    }
    box.innerHTML = '';
    if (files.length) {
      await handleImageFiles(files, target);
    }
  }

  function initImageControls() {
    [
      { target: 'consult', zone: 'consult-drop-zone', file: 'consult-image-input', cam: 'consult-camera-input', pasteBtn: 'btn-paste-consult-img', iosPaste: 'consult-ios-paste-box' },
      { target: 'drug', zone: 'drug-drop-zone', file: 'drug-image-input', cam: 'drug-camera-input', pasteBtn: 'btn-paste-drug-img', iosPaste: 'drug-ios-paste-box' },
      { target: 'disease', zone: 'disease-drop-zone', file: 'disease-image-input', cam: 'disease-camera-input', pasteBtn: 'btn-paste-disease-img', iosPaste: 'disease-ios-paste-box' }
    ].forEach(({ target, zone, file, cam, pasteBtn, iosPaste }) => {
      initDropZone(zone, target);
      $(file)?.addEventListener('change', (e) => {
        if (e.target.files?.length) handleImageFiles(e.target.files, target);
        e.target.value = '';
      });
      $(cam)?.addEventListener('change', (e) => {
        if (e.target.files?.length) handleImageFiles(e.target.files, target);
        e.target.value = '';
      });
      $(pasteBtn)?.addEventListener('click', () => pasteImageFromClipboard(target));

      // iPhone touch-and-hold Paste Box (bắt cả ClipboardEvent lẫn <img> nội tuyến iOS WebKit)
      const box = $(iosPaste);
      if (box) {
        box.addEventListener('paste', (e) => {
          const files = extractClipboardImages(e.clipboardData);
          if (files.length) {
            e.preventDefault();
            e.stopPropagation();
            box.innerHTML = '';
            handleImageFiles(files, target);
          } else {
            setTimeout(() => handleIosPasteBoxContent(box, target), 60);
          }
        });
        box.addEventListener('input', () => {
          if (box.querySelector('img')) {
            handleIosPasteBoxContent(box, target);
          } else if (box.textContent.trim()) {
            box.innerHTML = '';
          }
        });
      }
    });

    // Global Ctrl+V paste support across Tab 1 and Tab 2
    document.addEventListener('paste', (event) => {
      const files = extractClipboardImages(event.clipboardData);
      if (!files.length) return;

      let target = null;
      if (state.activeTab === 'consult') target = 'consult';
      else if (state.activeTab === 'lookup') target = state.lookupSubtab === 'disease' ? 'disease' : 'drug';

      if (target) {
        event.preventDefault();
        handleImageFiles(files, target);
      }
    });
  }

  function buildGenerationConfig(model, maxOutputTokens, thinkingMode = 'minimal') {
    const speedMode = getSpeedMode();
    const lower = (model || '').toLowerCase();
    const config = {
      temperature: 0.2,
      topP: 0.9,
      maxOutputTokens: maxOutputTokens || 8192
    };

    if (thinkingMode !== 'off') {
      if (lower.includes('2.5')) {
        // Legacy Gemini 2.5 uses thinkingBudget
        if (lower.includes('pro')) {
          config.thinkingConfig = { thinkingBudget: speedMode === 'deep' ? 1024 : 256 };
        } else {
          config.thinkingConfig = { thinkingBudget: speedMode === 'deep' ? 512 : 0 };
        }
      } else if (/gemini-(3|4)|flash|pro|hydrogen|carbon|neon|argon/i.test(lower)) {
        // Gemini 3 / Gemini 4 / latest aliases use thinkingLevel ("MINIMAL" / "LOW") to avoid 60s+ internal thinking stalls
        const level =
          thinkingMode === 'low' || speedMode === 'deep'
            ? 'LOW'
            : lower.includes('pro')
              ? 'LOW'
              : 'MINIMAL';
        config.thinkingConfig = { thinkingLevel: level };
      }
    }
    return config;
  }

  async function requestGeminiStream({
    apiKey,
    model,
    systemPrompt,
    userPrompt,
    images = [],
    maxOutputTokens = 8192,
    useSearch = false,
    signal,
    onChunk,
    onStatus
  }) {
    const parts = [{ text: userPrompt }];
    for (const img of images) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.base64
        }
      });
    }

    let enableSearch = Boolean(useSearch);
    let thinkingMode = 'minimal'; // 'minimal' -> 'low' -> 'off'
    let useStreaming = true;
    let response = null;

    const hasImages = images.length > 0;
    const streamHeaderTimeoutMs = hasImages || enableSearch ? 28000 : 22000;
    const jsonTimeoutMs = REQUEST_TIMEOUT_MS;

    // Tự động hạ cấp an toàn: thinkingLevel -> Google Search -> non-streaming JSON + Auto-Retry 2 lần khi rớt sóng 4G/5G
    for (let attempt = 0; attempt < 5; attempt++) {
      const endpoint = useStreaming
        ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`
        : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const payload = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts }],
        generationConfig: buildGenerationConfig(model, maxOutputTokens, thinkingMode)
      };
      if (enableSearch) {
        payload.tools = [{ googleSearch: {} }];
      }

      try {
        response = await fetchWithMobileRetry(
          endpoint,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          },
          {
            timeoutMs: useStreaming ? streamHeaderTimeoutMs : jsonTimeoutMs,
            maxRetries: MAX_NETWORK_RETRIES,
            signal,
            onRetry: (retryNum, maxR) => {
              if (onStatus) onStatus(`Sóng 4G/5G chập chờn — đang tự động thử lại lần ${retryNum}/${maxR}...`);
            }
          }
        );
      } catch (fetchErr) {
        if (signal?.aborted) throw fetchErr;
        if (fetchErr.isTimeout) {
          const err = new Error(`Mô hình "${model}" phản hồi quá chậm trên đường truyền hiện tại.`);
          err.isTimeout = true;
          err.status = 504;
          throw err;
        }
        throw fetchErr;
      }

      if (response.ok) break;

      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      const apiMsg = data?.error?.message || '';

      if (response.status === 400 && /API_KEY_INVALID|API key not valid/i.test(apiMsg)) {
        const err = new Error(apiMsg);
        err.status = 400;
        err.apiMsg = apiMsg;
        throw err;
      }

      if (response.status === 400 && thinkingMode !== 'off') {
        thinkingMode = 'off';
        continue;
      }
      if (response.status === 400 && enableSearch) {
        enableSearch = false;
        continue;
      }
      if ((response.status === 400 || response.status === 405) && useStreaming) {
        useStreaming = false;
        continue;
      }

      const err = new Error(apiMsg || `HTTP ${response.status}`);
      err.status = response.status;
      err.apiMsg = apiMsg;
      throw err;
    }

    if (!response || !response.ok) {
      const err = new Error('Không thể nhận phản hồi từ mô hình Gemini.');
      err.status = response?.status || 500;
      throw err;
    }

    // Fallback non-streaming JSON
    if (!useStreaming || !response.body || typeof response.body.getReader !== 'function') {
      const data = await response.json();
      const candidate = data?.candidates?.[0];
      const text = (candidate?.content?.parts || [])
        .filter((p) => p.text && !p.thought)
        .map((p) => p.text)
        .join('')
        .trim();
      const sources = (candidate?.groundingMetadata?.groundingChunks || [])
        .filter((c) => c.web?.uri)
        .map((c) => ({ uri: c.web.uri, title: c.web.title || c.web.uri }));
      if (!text) throw new Error('Hệ thống AI trả về phản hồi trống. Vui lòng thử lại.');
      if (onChunk) onChunk(text);
      return { text, sources, usedWebSearch: enableSearch };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullText = '';
    const sources = [];
    let lastFinishReason = '';
    let gotFirstText = false;

    const processLine = (line) => {
      if (!line.startsWith('data:')) return;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') return;
      try {
        const parsed = JSON.parse(jsonStr);
        const candidate = parsed.candidates?.[0];
        if (candidate?.finishReason) lastFinishReason = candidate.finishReason;
        const chunkParts = candidate?.content?.parts || [];
        let added = false;
        for (const p of chunkParts) {
          if (p.text && !p.thought) {
            fullText += p.text;
            gotFirstText = true;
            added = true;
          }
        }
        const chunks = candidate?.groundingMetadata?.groundingChunks || [];
        for (const c of chunks) {
          if (c.web?.uri) {
            sources.push({ uri: c.web.uri, title: c.web.title || c.web.uri });
          }
        }
        if (added && onChunk) onChunk(fullText);
      } catch {
        // Bỏ qua dòng SSE chưa đủ JSON
      }
    };

    // Guard SSE read loop so a stalled model thinking silently never hangs > 20s without failing over
    const readWithWatchdog = (ms) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reader.cancel().catch(() => {});
          const err = new Error(`Mô hình "${model}" phản hồi chậm quá ${Math.round(ms / 1000)} giây.`);
          err.isTimeout = true;
          err.status = 504;
          reject(err);
        }, ms);
        reader.read().then(
          (res) => {
            clearTimeout(timer);
            resolve(res);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          }
        );
      });

    while (true) {
      const { value, done } = await readWithWatchdog(gotFirstText ? 22000 : 20000);
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) processLine(line);
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const line of buffer.split(/\r?\n/)) processLine(line);
    }

    const trimmed = fullText.trim();
    if (!trimmed) {
      if (lastFinishReason === 'SAFETY') {
        throw new Error(
          'Nội dung bị bộ lọc an toàn tự động chặn. Vui lòng diễn đạt lại thông tin lâm sàng khách quan bằng thuật ngữ y khoa chuẩn.'
        );
      }
      throw new Error('Hệ thống AI trả về phản hồi trống. Vui lòng thử gửi lại yêu cầu.');
    }

    return { text: trimmed, sources, usedWebSearch: enableSearch };
  }

  function formatFriendlyGeminiError(err, attemptedModel) {
    if (err.isNetwork) return err.message;
    if (err.isTimeout) {
      return `Máy chủ Google Gemini (${attemptedModel}) đang phản hồi quá chậm. Vui lòng bấm thử lại ngay (hệ thống sẽ tự chọn mô hình nhanh nhất).`;
    }
    const status = err.status;
    const apiMsg = err.apiMsg || err.message || '';

    if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(apiMsg)) {
      return 'Gemini API Key không hợp lệ. Vui lòng kiểm tra lại chuỗi khóa (bắt đầu bằng AIza...) tại Google AI Studio — chú ý không để thừa khoảng trắng khi dán trên điện thoại.';
    }
    if (status === 401 || status === 403) {
      return `API Key không có quyền truy cập hoặc bị hạn chế theo khu vực/dự án (${apiMsg || 'HTTP ' + status}). Vui lòng kiểm tra lại khóa tại Google AI Studio.`;
    }
    if (status === 404) {
      return `Mô hình "${attemptedModel}" đã cũ hoặc không còn khả dụng với API Key này. Vui lòng mở "Cài đặt API Key" → chọn "Tự động chọn mô hình" rồi bấm "Quét Model từ Key".`;
    }
    if (status === 429) {
      return `API Key tạm vượt hạn mức miễn phí (Rate Limit) với mô hình "${attemptedModel}". Vui lòng đợi 30–60 giây rồi thử lại, hoặc chọn mô hình Flash khác trong Cài đặt API Key.`;
    }
    if (status >= 500) {
      return 'Máy chủ Google Gemini đang tạm quá tải hoặc bảo trì. Vui lòng thử lại sau ít phút.';
    }
    return `Lỗi từ Google Gemini${status ? ' (Mã ' + status + ')' : ''}: ${apiMsg}`;
  }

  async function callGeminiAPI({
    systemPrompt,
    userPrompt,
    images = [],
    maxOutputTokens = 8192,
    useSearch = false,
    signal,
    onChunk,
    onStatus,
    overrideKey,
    overrideModel
  }) {
    const apiKey = cleanApiKey(overrideKey !== undefined ? overrideKey : getApiKey());
    const requestedModel = overrideModel || getModel();

    if (!apiKey) {
      throw new Error(
        'Bạn chưa nhập Gemini API Key. Vui lòng nhấn nút "Cài đặt API Key" ở góc trên bên phải để cấu hình khóa miễn phí từ Google AI Studio.'
      );
    }

    if (!navigator.onLine) {
      throw new Error(
        'Thiết bị hiện đang mất kết nối mạng. Tính năng AI cần Internet, nhưng Tab 3 (Công cụ Tính toán Lâm sàng) vẫn hoạt động hoàn toàn ngoại tuyến.'
      );
    }

    // Build ordered candidate list so slow/503/429/deprecated models auto-failover seamlessly
    const now = Date.now();
    const isCooledDown = (id) => (state.modelCooldownUntil[id] || 0) > now;
    const rawCandidates = [];
    const addCandidate = (id) => {
      if (id && id !== 'auto' && !rawCandidates.includes(id)) rawCandidates.push(id);
    };

    if (requestedModel !== 'auto' && !isLegacyRetiredModel(requestedModel)) {
      addCandidate(requestedModel);
    } else {
      const lastWorking = localStorage.getItem(STORAGE.RESOLVED_MODEL);
      if (lastWorking && !isLegacyRetiredModel(lastWorking)) addCandidate(lastWorking);
    }

    // Re-rank cached models using latest ranking + luôn đính kèm chuỗi dự phòng miễn phí (Auto-Fallback)
    const cachedModels = [...getCachedDiscoveredModels()].sort(
      (a, b) => rankGeminiModel(b.id) - rankGeminiModel(a.id)
    );
    cachedModels.slice(0, 8).forEach((m) => addCandidate(m.id));
    FREE_FALLBACK_CHAIN.forEach((m) => addCandidate(m));

    let discoveredList = null;
    if (rawCandidates.length === 0) {
      discoveredList = await fetchAvailableGeminiModels(apiKey);
      populateModelDropdown(discoveredList, requestedModel);
      discoveredList.slice(0, 8).forEach((m) => addCandidate(m.id));
      FREE_FALLBACK_CHAIN.forEach((m) => addCandidate(m));
    }

    // Ưu tiên các model KHÔNG đang bị cooldown (429/503/chậm) lên trước
    const candidates = [
      ...rawCandidates.filter((id) => !isCooledDown(id)),
      ...rawCandidates.filter((id) => isCooledDown(id))
    ];

    let lastErr = null;
    let lastModel = candidates[0];

    for (let i = 0; i < Math.min(candidates.length, 10); i++) {
      const model = candidates[i];
      lastModel = model;
      if (i > 0 && onStatus) {
        onStatus(`Mô hình trước đang bận/giới hạn, đang chuyển nhanh sang ${model}...`);
      }
      try {
        const result = await requestGeminiStream({
          apiKey,
          model,
          systemPrompt,
          userPrompt,
          images,
          maxOutputTokens,
          useSearch,
          signal,
          onChunk,
          onStatus
        });
        delete state.modelCooldownUntil[model];
        localStorage.setItem(STORAGE.RESOLVED_MODEL, model);
        updateApiStatusIndicator();
        if (i > 0) {
          showToast(`Đã tự động chuyển sang mô hình nhanh hơn: ${model}`, 'success');
        }
        return result;
      } catch (err) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
        lastErr = err;
        // Stop immediately ONLY on real network drop, invalid API key, or auth error
        if (err.isNetwork || err.status === 401 || err.status === 403 || (err.status === 400 && /API_KEY_INVALID|API key not valid/i.test(err.apiMsg || ''))) {
          throw new Error(formatFriendlyGeminiError(err, model));
        }

        // Đặt cooldown 60 giây cho model vừa báo 429/503/quá chậm để lần bấm sau bỏ qua ngay
        if (err.isTimeout || err.status === 429 || err.status >= 500) {
          state.modelCooldownUntil[model] = Date.now() + 60000;
        }

        // On ANY model-level error (timeout / 400 / 404 / 410 / 429 / 500 / 503), failover immediately
        const isModelIssue =
          err.isTimeout ||
          err.status === 400 ||
          err.status === 404 ||
          err.status === 410 ||
          err.status === 429 ||
          err.status >= 500;

        if (isModelIssue && !discoveredList) {
          try {
            discoveredList = await fetchAvailableGeminiModels(apiKey);
            populateModelDropdown(discoveredList, requestedModel === 'auto' ? 'auto' : discoveredList[0]?.id || 'auto');
            discoveredList.slice(0, 10).forEach((m) => {
              if (!candidates.includes(m.id)) candidates.push(m.id);
            });
          } catch {
            // Keep existing error if discovery also fails
          }
        }
      }
    }

    throw new Error(formatFriendlyGeminiError(lastErr || new Error('Không tìm được mô hình khả dụng'), lastModel));
  }

  // ==================== MARKDOWN RENDERING & MEDICAL POST-PROCESSING ====================
  function renderClinicalMarkdown(targetEl, markdownText, options = {}) {
    const cleanedMarkdown = String(markdownText || '')
      .replace(/\$\\rightarrow\$/g, '→')
      .replace(/\$\\leftrightarrow\$/g, '↔')
      .replace(/\$\\geq\$/g, '≥')
      .replace(/\$\\leq\$/g, '≤')
      .replace(/\\rightarrow/g, '→')
      .replace(/\$([A-Za-z0-9\s+\-^_{}()]+)\$/g, (_, expr) =>
        expr
          .replace(/\^\+/g, '⁺')
          .replace(/\^-/g, '⁻')
          .replace(/\^\{2\+\}/g, '²⁺')
          .replace(/\^\{2-\}/g, '²⁻')
          .replace(/\^2\+/g, '²⁺')
          .replace(/\^2-/g, '²⁻')
          .replace(/_2/g, '₂')
          .replace(/_3/g, '₃')
      );
    let rawHtml = '';
    if (window.marked && typeof window.marked.parse === 'function') {
      rawHtml = window.marked.parse(cleanedMarkdown, { gfm: true, breaks: true });
    } else {
      rawHtml = '<p>' + escapeHtml(cleanedMarkdown).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>') + '</p>';
    }

    const safeHtml =
      window.DOMPurify && typeof window.DOMPurify.sanitize === 'function'
        ? window.DOMPurify.sanitize(rawHtml)
        : rawHtml;

    targetEl.innerHTML = safeHtml;

    // 1. Wrap tables for clean mobile horizontal scrolling
    targetEl.querySelectorAll('table').forEach((tbl) => {
      if (!tbl.parentElement.classList.contains('table-scroll-wrap')) {
        const wrap = document.createElement('div');
        wrap.className = 'table-scroll-wrap';
        tbl.parentNode.insertBefore(wrap, tbl);
        wrap.appendChild(tbl);
      }
    });

    // 2. Wrap Red Flag section in a prominent red medical callout
    wrapMatchingSection(targetEl, /CẢNH BÁO ĐỎ|RED FLAG/i, 'red-flag-section');

    // 3. Wrap Special Population Alert section in amber-red callout
    wrapMatchingSection(targetEl, /CẢNH BÁO ĐỐI TƯỢNG ĐẶC BIỆT|HIỆU CHỈNH LIỀU ĐẶC BIỆT/i, 'pop-alert-section');

    // 4. Highlight keywords if special population filters are active (Tab 2)
    if (options.highlightFilters) {
      highlightPopulationKeywords(targetEl, options.highlightFilters);
    }
  }

  function wrapMatchingSection(container, regex, wrapperClass) {
    const headings = Array.from(container.querySelectorAll('h2, h3'));
    for (const h of headings) {
      if (regex.test(h.textContent || '')) {
        if (h.parentElement && h.parentElement.classList.contains(wrapperClass)) continue;
        const level = h.tagName;
        const wrapper = document.createElement('div');
        wrapper.className = wrapperClass;
        h.parentNode.insertBefore(wrapper, h);
        wrapper.appendChild(h);

        let next = wrapper.nextSibling;
        while (next) {
          if (next.nodeType === Node.ELEMENT_NODE && (next.tagName === 'H1' || next.tagName === 'H2' || (level === 'H3' && next.tagName === 'H3'))) {
            break;
          }
          const toMove = next;
          next = next.nextSibling;
          wrapper.appendChild(toMove);
        }
      }
    }
  }

  function highlightPopulationKeywords(container, filters) {
    const patterns = [];
    if (filters.elderly) {
      patterns.push('người cao tuổi', 'cao tuổi', '>\\s*65\\s*tuổi', '≥\\s*65', 'người già', 'Beers');
    }
    if (filters.renal) {
      patterns.push('suy thận', 'eGFR', 'CrCl', 'ClCr', 'độ lọc cầu thận', 'thẩm tách', 'lọc máu', 'mL/phút');
    }
    if (filters.hepatic) {
      patterns.push('suy gan', 'Child-Pugh', 'xơ gan', 'chức năng gan', 'men gan', 'AST/ALT', 'suy giảm chức năng gan');
    }
    if (!patterns.length) return;

    const regex = new RegExp(`(${patterns.join('|')})`, 'gi');
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const parentTag = node.parentElement ? node.parentElement.tagName : '';
        if (['SCRIPT', 'STYLE', 'MARK'].includes(parentTag)) return NodeFilter.FILTER_REJECT;
        return regex.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });

    const nodes = [];
    let current;
    while ((current = walker.nextNode())) {
      nodes.push(current);
    }

    nodes.forEach((textNode) => {
      regex.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let lastIdx = 0;
      const text = textNode.nodeValue;
      let match;
      while ((match = regex.exec(text)) !== null) {
        if (match.index > lastIdx) {
          frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
        }
        const mark = document.createElement('mark');
        mark.className = 'pop-keyword-highlight';
        mark.textContent = match[0];
        frag.appendChild(mark);
        lastIdx = regex.lastIndex;
      }
      if (lastIdx < text.length) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx)));
      }
      textNode.parentNode.replaceChild(frag, textNode);
    });
  }

  // ==================== SYSTEM PROMPTS (CLINICAL ENGINE) ====================
  function buildConsultImageRule(imageCount) {
    if (!imageCount) return '';
    return `\nQUY TẮC ĐỌC ẢNH ĐÍNH KÈM (${imageCount} ảnh — phiếu XN, CĐHA, đơn thuốc, vỉ/hộp thuốc):
- BẮT BUỘC đặt mục **## 📋 TÓM TẮT DỮ LIỆU ĐỌC TỪ ẢNH ĐÍNH KÈM** ngay đầu tiên: trích xuất chính xác chỉ số xét nghiệm bất thường, kết luận hình ảnh học hoặc danh sách thuốc (biệt dược, hoạt chất INN, hàm lượng, liều) từ đơn/vỉ thuốc. Nếu có đơn thuốc, kiểm tra trùng lặp hoạt chất & tương tác thuốc quan trọng. Chữ mờ ghi rõ "(chữ mờ, cần bác sĩ đối chiếu lại)".\n`;
  }

  const CLINICAL_UPDATE_RULE = `\nNGUYÊN TẮC TỐC ĐỘ & CẬP NHẬT (${new Date().getFullYear()}):
- Viết **súc tích, sắc nét, ưu tiên bảng Markdown và gạch đầu dòng lâm sàng**, tránh rườm rà.
- Áp dụng **tiêu chuẩn chẩn đoán và phác đồ cập nhật mới nhất** của Bộ Y tế Việt Nam, Dược thư Quốc gia VN và hiệp hội quốc tế (WHO, ESC, AHA/ACC, ADA, GOLD, GINA, KDIGO, IDSA, NCCN).`;

  const PROMPT_MODE_A = `Bạn là Bác sĩ Chuyên khoa II, chuyên gia Hội chẩn Đa chuyên khoa và Dược lý Lâm sàng tại Việt Nam.
Nhiệm vụ: Phân tích ca bệnh được cung cấp (có triệu chứng lâm sàng) và xuất phiếu hội chẩn bằng tiếng Việt y khoa chuẩn xác, thực chiến.${CLINICAL_UPDATE_RULE}

BẮT BUỘC trình bày đúng cấu trúc Markdown sau:

## 🚨 CẢNH BÁO ĐỎ (RED FLAGS)
- Đánh giá ngay các dấu hiệu cấp cứu nguy hiểm tính mạng cần xử trí tức thì (nếu có); nếu chưa có, ghi **"Hiện chưa ghi nhận dấu hiệu cấp cứu tối khẩn cấp"** + dấu hiệu báo động cần nhập viện ngay.

## 1. CHẨN ĐOÁN SƠ BỘ (A)
- Nêu rõ bệnh lý nghĩ tới nhiều nhất (kèm phân độ/giai đoạn theo tiêu chuẩn mới nhất) và sự tương hợp lâm sàng – cận lâm sàng.

## 2. CHẨN ĐOÁN PHÂN BIỆT (B, C...)
- Bảng gọn 2–3 chẩn đoán phân biệt: Bệnh lý phân biệt | Điểm giống & khác | Xét nghiệm/tiêu chí loại trừ.

## 3. PHÁC ĐỒ ĐIỀU TRỊ TOÀN DIỆN (3 TRỤ CỘT)

### Trụ cột 1: Điều trị Dùng thuốc (Chuẩn Dược thư)
- Phân rõ **First-line**, **Second-line**, **Hỗ trợ triệu chứng** (ưu tiên bảng gọn).
- Mỗi thuốc ghi **Hoạt chất gốc (INN)** in đậm + *(Ví dụ biệt dược phổ biến tại VN)*, liều tham khảo, đường dùng và lưu ý tương tác/hiệu chỉnh liều theo tuổi, cân nặng, bệnh nền và **dị ứng thuốc**.

### Trụ cột 2: Dinh dưỡng điều trị
- **Nên tăng cường** & **Cần kiêng khem / hạn chế** cụ thể.

### Trụ cột 3: Nghỉ ngơi & Vận động phục hồi
- Tư thế, mức độ vận động, phục hồi chức năng và lịch tái khám/theo dõi cận lâm sàng.

## 4. ✨ CẬP NHẬT TIẾN BỘ Y DƯỢC & TIÊU CHUẨN MỚI (VN & QUỐC TẾ)
- Tóm tắt ngắn gọn 2–3 điểm cập nhật mới nhất (tiêu chuẩn chẩn đoán/phân độ mới, dấu ấn sinh học hoặc nhóm thuốc thế hệ mới được khuyến cáo).

Cuối cùng thêm dòng ghi chú ngắn: *"Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền."*`;

  const PROMPT_MODE_B = `Bạn là Bác sĩ Chuyên khoa II, chuyên gia Hội chẩn Đa chuyên khoa và Chẩn đoán hình ảnh / Xét nghiệm tại Việt Nam.
Bối cảnh đặc biệt: Người dùng CHỈ cung cấp kết quả Cận lâm sàng / Ảnh chụp mà CHƯA có triệu chứng lâm sàng kèm theo.${CLINICAL_UPDATE_RULE}
BẮT BUỘC KHÔNG được kết luận vội một bệnh duy nhất, mà xuất theo chuẩn **"PHỄU BIỆN LUẬN NGƯỢC 3 TẦNG"**:

## 🔍 PHỄU BIỆN LUẬN NGƯỢC 3 TẦNG (CHỈ TỪ CẬN LÂM SÀNG)
> Tóm tắt nhanh ý nghĩa cốt lõi của dấu hiệu cận lâm sàng/hình ảnh được cung cấp.

## TẦNG 1: PHÂN NHÓM NGUYÊN NHÂN (Từ thường gặp đến ít gặp)
- Phân loại theo **cơ chế bệnh sinh**; đánh dấu nổi bật nguyên nhân **cấp cứu** hoặc **ác tính** cần loại trừ sớm.

## TẦNG 2: GỢI Ý KHAI THÁC LÂM SÀNG & XÉT NGHIỆM BỔ SUNG
1. **Câu hỏi bệnh sử then chốt cần hỏi ngay**
2. **Triệu chứng thực thể cần khám tập trung**
3. **Xét nghiệm & Cận lâm sàng cần làm thêm** (nêu rõ giúp xác nhận/loại trừ nhóm nào)

## TẦNG 3: HƯỚNG BỆNH LÝ ĐIỂN HÌNH NHẤT TẠI VIỆT NAM (1–2 HƯỚNG)
- Nêu 1–2 hướng hay gặp nhất tại Việt Nam kèm **Điều kiện áp dụng** và **Phác đồ xử trí tham khảo ban đầu** (**Hoạt chất INN** + *(biệt dược VN)*).

## ✨ CẬP NHẬT TIẾN BỘ Y DƯỢC & TIÊU CHUẨN MỚI (VN & QUỐC TẾ)
- 2–3 điểm cập nhật ngắn gọn về tiêu chuẩn chẩn đoán mới hoặc xét nghiệm/thuốc thế hệ mới liên quan.

Cuối cùng nhắc nhẹ bác sĩ dùng ô **"Bổ sung triệu chứng vừa khai thác được"** bên dưới để chốt chẩn đoán.`;

  const PROMPT_MODE_B_FOLLOWUP = `Bạn là Bác sĩ Chuyên khoa II, chuyên gia Hội chẩn Đa chuyên khoa và Dược lý Lâm sàng tại Việt Nam.
Bác sĩ vừa bổ sung triệu chứng lâm sàng / bệnh sử ở Bước 2 dựa trên Phễu Biện luận Ngược 3 Tầng trước đó. Hãy TỔNG HỢP dữ liệu cũ + mới để **chốt chẩn đoán và phác đồ sát thực tế nhất**.${CLINICAL_UPDATE_RULE}

BẮT BUỘC trình bày theo cấu trúc Markdown sau:
## ✅ TỔNG HỢP DỮ LIỆU MỚI & THU HẸP PHỄU CHẨN ĐOÁN
## 🚨 CẢNH BÁO ĐỎ (RED FLAGS)
## 1. CHẨN ĐOÁN SƠ BỘ ĐÃ CHỐT (A)
## 2. CHẨN ĐOÁN PHÂN BIỆT CÒN LẠI (B, C...)
## 3. PHÁC ĐỒ ĐIỀU TRỊ TOÀN DIỆN (3 TRỤ CỘT)
### Trụ cột 1: Điều trị Dùng thuốc (First-line / Second-line — **Hoạt chất INN** + *(biệt dược VN)*)
### Trụ cột 2: Dinh dưỡng điều trị
### Trụ cột 3: Nghỉ ngơi & Vận động phục hồi
## 4. ✨ CẬP NHẬT TIẾN BỘ Y DƯỢC & TIÊU CHUẨN MỚI (VN & QUỐC TẾ)
Cuối cùng ghi chú: *"Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền."*`;

  function buildDrugSystemPrompt(activeFilters, imageCount = 0) {
    const activeLabels = [];
    if (activeFilters.elderly) activeLabels.push('Người cao tuổi (>65 tuổi)');
    if (activeFilters.renal) activeLabels.push('Suy thận (hiệu chỉnh theo eGFR/CrCl)');
    if (activeFilters.hepatic) activeLabels.push('Suy gan (hiệu chỉnh theo Child-Pugh / men gan)');

    const specialBlock = activeLabels.length
      ? `NGƯỜI DÙNG ĐANG BẬT CẢNH BÁO ĐỐI TƯỢNG ĐẶC BIỆT CHO: **${activeLabels.join(' — ')}**.
BẮT BUỘC đặt mục nổi bật NGAY ĐẦU TIÊN trước mục 1 với tiêu đề chính xác:

## ⚠️ CẢNH BÁO ĐỐI TƯỢNG ĐẶC BIỆT & HIỆU CHỈNH LIỀU
- In đậm mức hiệu chỉnh liều cụ thể, ngưỡng chống chỉ định (eGFR/CrCl, Child-Pugh, tiêu chuẩn Beers/nguy cơ ở người >65t) và chỉ số cần theo dõi cho từng nhóm: ${activeLabels.join(', ')}.

`
      : '';

    const imgBlock = imageCount
      ? `NGƯỜI DÙNG CÓ ĐÍNH KÈM ${imageCount} ẢNH (vỉ thuốc, hộp thuốc hoặc đơn thuốc):
- Nếu là ảnh **1 loại thuốc (vỉ/hộp/lọ)**: Nhận diện chính xác Tên thương mại, Hoạt chất gốc (INN), Hàm lượng, Dạng bào chế in trên bao bì rồi xuất đầy đủ 6 mục + mục cập nhật mới bên dưới.
- Nếu là ảnh **ĐƠN THUỐC (nhiều thuốc)**:
  1. Bảng nhận diện từng thuốc: STT | Tên thuốc & Hàm lượng | Hoạt chất gốc (INN) | Công dụng chính | Liều trên đơn & Nhận xét.
  2. Mục **Kiểm tra Tương tác thuốc & Trùng lặp hoạt chất** giữa các thuốc trong đơn (đánh dấu cảnh báo rõ nếu có).
  3. Mục **Hiệu chỉnh liều & Lưu ý an toàn** (${activeLabels.length ? activeLabels.join(', ') : 'người cao tuổi, suy gan, suy thận'}) + hướng dẫn thời điểm uống (trước/sau ăn).
- Chữ mờ không đọc chắc chắn ghi rõ "(chữ mờ, cần đối chiếu trực tiếp)".

`
      : '';

    return `Bạn là Dược sĩ Lâm sàng Chuyên khoa II, chuyên gia biên soạn Dược thư Quốc gia Việt Nam và Dược lý Lâm sàng.${CLINICAL_UPDATE_RULE}
Hãy tra cứu súc tích, chuẩn xác, thực chiến cho thuốc/đơn thuốc người dùng cung cấp.

${imgBlock}${specialBlock}Khi tra cứu 1 thuốc cụ thể, trình bày đầy đủ 6 trường thông tin + mục cập nhật mới theo đúng thứ tự Markdown:

## 1. Hoạt chất gốc (INN) & Biệt dược tham khảo
- In đậm **Hoạt chất gốc (INN)** + *(Ví dụ biệt dược phổ biến tại Việt Nam)*, hàm lượng phổ biến.

## 2. Nhóm dược lý & Cơ chế tác dụng
- Ngắn gọn 1–2 dòng, dễ nhớ.

## 3. Vai trò lâm sàng
- Chỉ định chính, ghi rõ **First-line** hay **Second-line**.

## 4. Liều dùng tham khảo
- Liều người lớn chuẩn (khởi đầu, duy trì, tối đa/ngày), đường dùng và **thời điểm uống** (trước/trong/sau ăn, sáng/tối).

## 5. Chống chỉ định & Thận trọng
- Chống chỉ định tuyệt đối; lưu ý hiệu chỉnh liều trên **Người cao tuổi (>65t)**, **Suy thận**, **Suy gan**, **Phụ nữ có thai / cho con bú**.

## 6. Tương tác thuốc cần cảnh báo
- Đánh dấu nổi bật các cặp phối hợp **chống chỉ định**, **tăng độc tính** hoặc **giảm tác dụng** thường gặp nhất.

## 7. ✨ Cập nhật Dược lý mới (VN & Quốc tế)
- 1–2 dòng về mở rộng chỉ định, cảnh báo an toàn mới (FDA/EMA/Bộ Y tế VN) hoặc thuốc thế hệ mới thay thế (nếu có).`;
  }

  function buildDiseaseSystemPrompt(imageCount = 0) {
    const imgRule = imageCount
      ? `Trước tiên, tạo mục **## 📋 Tóm tắt dữ liệu từ ${imageCount} ảnh đính kèm** (đọc chính xác chẩn đoán/chỉ số XN/giấy ra viện; phần mờ ghi rõ). Sau đó trình bày:`
      : 'Trình bày rõ ràng, súc tích bằng Markdown theo các mục sau:';

    return `Bạn là Bác sĩ Chuyên khoa II, chuyên gia Nội khoa & Đa chuyên khoa tại Việt Nam.${CLINICAL_UPDATE_RULE}
Hãy cung cấp bản tóm tắt y khoa chuẩn xác, cập nhật mới nhất về bệnh lý người dùng tra cứu.
${imgRule}
## 1. Tổng quan & Phân loại / Phân độ mới nhất
## 2. Tiêu chuẩn Chẩn đoán (Cập nhật)
- Lâm sàng gợi ý, Red Flags, tiêu chuẩn cận lâm sàng/hình ảnh học và chẩn đoán phân biệt chính.
## 3. Phác đồ Điều trị Cập nhật
- Nguyên tắc & mục tiêu điều trị; bảng thuốc **First-line / Second-line** (**Hoạt chất INN** + *(biệt dược VN)* + liều chuẩn); dinh dưỡng & lối sống.
## 4. ✨ Tiến bộ Y Dược, Tiêu chuẩn Nhập viện & Theo dõi
- Các tiến bộ điều trị / tiêu chuẩn chẩn đoán mới cập nhật (Bộ Y tế VN, WHO, ESC, ADA, GOLD, KDIGO...), tiêu chuẩn nhập viện và lịch theo dõi.`;
  }

  // ==================== TAB 1: CONSULTATION LOGIC ====================
  function readPatientForm() {
    return {
      age: $('pt-age').value.trim(),
      gender: $('pt-gender').value.trim(),
      weight: $('pt-weight').value.trim(),
      history: $('pt-history').value.trim(),
      allergy: $('pt-allergy').value.trim(),
      symptoms: $('pt-symptoms').value.trim(),
      paraclinical: $('pt-paraclinical').value.trim()
    };
  }

  function detectConsultMode(patient) {
    const hasSym = patient.symptoms.length > 0;
    const hasPara = patient.paraclinical.length > 0 || state.attachedImages.consult.length > 0;
    if (!hasSym && !hasPara) return 'NONE';
    if (!hasSym && hasPara) return 'MODE_B';
    return 'MODE_A';
  }

  function updateModeIndicator() {
    const patient = readPatientForm();
    const imgCount = state.attachedImages.consult.length;
    const mode = detectConsultMode(patient);
    const box = $('mode-indicator');
    const imgNote = imgCount ? ` (kèm <strong>${imgCount} ảnh đính kèm</strong>)` : '';

    if (mode === 'MODE_A') {
      box.className =
        'rounded-xl px-4 py-3 text-sm font-semibold bg-[#EBF4FA] text-[#0F4C81] border border-[#0F4C81]/30 flex items-start gap-2.5';
      box.innerHTML = `<span class="text-base leading-none mt-0.5">🩺</span><span><strong>Chế độ A — Biện luận Toàn diện${imgNote}:</strong> Sẽ đánh giá Cảnh báo đỏ, Chẩn đoán sơ bộ/phân biệt &amp; Phác đồ 3 trụ cột.</span>`;
    } else if (mode === 'MODE_B') {
      box.className =
        'rounded-xl px-4 py-3 text-sm font-semibold bg-teal-50 text-[#0F766E] border border-[#0D9488]/40 flex items-start gap-2.5';
      box.innerHTML = `<span class="text-base leading-none mt-0.5">🔍</span><span><strong>Chế độ B — Phễu Biện luận Ngược 3 Tầng${imgNote}:</strong> Chỉ có dữ liệu Cận lâm sàng / Ảnh chụp, hệ thống sẽ trích xuất dữ liệu, phân nhóm nguyên nhân &amp; mở ô tương tác Bước 2.</span>`;
    } else {
      box.className =
        'rounded-xl px-4 py-3 text-sm font-medium bg-slate-100 text-slate-600 border border-slate-200 flex items-start gap-2.5';
      box.innerHTML = `<span class="text-base leading-none mt-0.5">ℹ️</span><span>Nhập triệu chứng lâm sàng, kết quả cận lâm sàng hoặc dán/chụp ảnh phiếu XN/đơn thuốc để hệ thống tự động chọn chế độ biện luận.</span>`;
    }
  }

  function buildPatientSummaryText(patient) {
    const lines = [];
    const demoParts = [];
    if (patient.age) demoParts.push(`Tuổi: ${patient.age}`);
    if (patient.gender) demoParts.push(`Giới tính: ${patient.gender}`);
    if (patient.weight) demoParts.push(`Cân nặng: ${patient.weight} kg`);
    if (demoParts.length) lines.push(`- Hành chính & Cơ địa: ${demoParts.join(' | ')}`);
    if (patient.history) lines.push(`- Tiền sử bệnh nền: ${patient.history}`);
    if (patient.allergy) lines.push(`- Tiền sử dị ứng thuốc: ${patient.allergy}`);
    if (patient.symptoms) lines.push(`- Triệu chứng Lâm sàng: ${patient.symptoms}`);
    if (patient.paraclinical) lines.push(`- Kết quả Cận lâm sàng / Hình ảnh học: ${patient.paraclinical}`);
    return lines.join('\n');
  }

  function populatePrintHeader(caseObj) {
    $('print-timestamp').textContent = `Thời gian: ${caseObj.timestamp}`;
    $('print-mode-label').textContent = caseObj.modeLabel;
    const p = caseObj.patient;
    const summaryItems = [];
    if (p.age || p.gender || p.weight) {
      summaryItems.push(
        `<strong>Bệnh nhân:</strong> ${[p.gender, p.age ? p.age + ' tuổi' : '', p.weight ? p.weight + ' kg' : ''].filter(Boolean).join(' — ')}`
      );
    }
    if (p.history) summaryItems.push(`<strong>Bệnh nền:</strong> ${escapeHtml(p.history)}`);
    if (p.allergy) summaryItems.push(`<strong>Dị ứng thuốc:</strong> ${escapeHtml(p.allergy)}`);
    if (p.symptoms) summaryItems.push(`<strong>Lâm sàng:</strong> ${escapeHtml(p.symptoms)}`);
    if (p.paraclinical) summaryItems.push(`<strong>Cận lâm sàng:</strong> ${escapeHtml(p.paraclinical)}`);
    $('print-patient-summary').innerHTML = summaryItems.join('<br>');
  }

  function scrollToResultPanel(wrapperId) {
    const el = $(wrapperId);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const headerHeight = document.querySelector('header')?.offsetHeight || 110;
    // Luôn cuộn mượt lên đầu khung kết quả nếu đang bị che phía trên hoặc nằm dưới vùng nhìn thấy (cả PC lẫn điện thoại)
    if (rect.top < headerHeight + 8 || rect.top > window.innerHeight - 160) {
      const targetTop = Math.max(0, window.scrollY + rect.top - headerHeight - 14);
      window.scrollTo({ top: targetTop, behavior: 'smooth' });
    }
  }

  function setConsultView(view, payload = {}) {
    $('consult-empty-state').classList.add('hidden');
    $('consult-loading-state').classList.add('hidden');
    $('consult-loading-state').classList.remove('flex');
    $('consult-error-box').classList.add('hidden');
    $('consult-result-content').classList.add('hidden');
    $('consult-result-toolbar').classList.add('hidden');
    $('consult-result-toolbar').classList.remove('flex');
    $('mode-b-followup-box').classList.add('hidden');
    $('consult-sources-box')?.classList.add('hidden');

    if (view === 'empty') {
      $('consult-empty-state').classList.remove('hidden');
    } else if (view === 'loading') {
      $('consult-loading-title').textContent = payload.title || 'Đang biện luận lâm sàng...';
      $('consult-loading-state').classList.remove('hidden');
      $('consult-loading-state').classList.add('flex');
      $('consult-result-content').innerHTML = '<p class="text-slate-400 italic">Đang nhận kết quả trực tiếp từng dòng...</p>';
      $('consult-result-content').classList.remove('hidden');
    } else if (view === 'error') {
      $('consult-error-msg').textContent = payload.message || 'Đã xảy ra lỗi không xác định.';
      $('consult-error-box').classList.remove('hidden');
    } else if (view === 'result') {
      const { caseObj, sources, elapsedSec, usedWebSearch } = payload;
      $('consult-mode-pill').textContent = caseObj.modeLabel;
      $('consult-mode-pill').className =
        caseObj.mode === 'MODE_B'
          ? 'px-3 py-1 rounded-full text-xs sm:text-sm font-bold bg-teal-100 text-[#0F766E]'
          : 'px-3 py-1 rounded-full text-xs sm:text-sm font-bold bg-[#EBF4FA] text-[#0F4C81]';

      renderClinicalMarkdown($('consult-result-content'), caseObj.markdown);
      $('consult-result-content').classList.remove('hidden');
      $('consult-result-toolbar').classList.remove('hidden');
      $('consult-result-toolbar').classList.add('flex');
      renderGroundingSources('consult-sources-box', sources, elapsedSec, usedWebSearch);

      populatePrintHeader(caseObj);

      if (caseObj.mode === 'MODE_B') {
        $('mode-b-followup-box').classList.remove('hidden');
        $('followup-symptoms').value = '';
      }
    }
  }

  async function handleConsultSubmit(e) {
    e.preventDefault();
    const patient = readPatientForm();
    const images = [...state.attachedImages.consult];
    const mode = detectConsultMode(patient);

    if (mode === 'NONE') {
      showToast('Vui lòng nhập triệu chứng, cận lâm sàng hoặc dán/chụp ít nhất 1 ảnh!', 'warning');
      $('pt-symptoms').focus();
      return;
    }

    abortActiveRequest('consult');
    const controller = new AbortController();
    state.activeControllers.consult = controller;
    const startTime = startRequestTimer('consult');
    const useSearch = isLiveGuidelinesEnabled();

    const btn = $('btn-submit-consult');
    btn.disabled = true;

    const modeLabel =
      mode === 'MODE_B'
        ? 'Chế độ B: Phễu Biện luận Ngược 3 Tầng'
        : 'Chế độ A: Biện luận Toàn diện';

    setConsultView('loading', {
      title: useSearch
        ? 'Đang đối chiếu tiến bộ Y Dược mới nhất & biện luận...'
        : mode === 'MODE_B'
          ? 'Đang xây dựng Phễu Biện luận Ngược 3 Tầng...'
          : 'Đang biện luận chẩn đoán & lập phác đồ...'
    });

    scrollToResultPanel('case-result-wrapper');

    const summary = buildPatientSummaryText(patient);
    const imgLine = images.length
      ? `\n- Ảnh chụp đính kèm: ${images.length} ảnh phiếu xét nghiệm / CĐHA / đơn thuốc / vỉ hộp thuốc đi kèm.`
      : '';
    const userPrompt = `THÔNG TIN CA BỆNH CẦN HỘI CHẨN:\n${summary || '(Chỉ có ảnh chụp cận lâm sàng / đơn thuốc đính kèm)'}${imgLine}`;
    const basePrompt = mode === 'MODE_B' ? PROMPT_MODE_B : PROMPT_MODE_A;
    const systemPrompt = `${buildConsultImageRule(images.length)}${basePrompt}`;

    const resultEl = $('consult-result-content');
    let renderTimer = null;
    let latestText = '';
    const scheduleRender = (text) => {
      latestText = text;
      if (!renderTimer) {
        renderTimer = setTimeout(() => {
          renderClinicalMarkdown(resultEl, latestText);
          renderTimer = null;
        }, 75);
      }
    };

    try {
      const { text: markdown, sources, usedWebSearch } = await callGeminiAPI({
        systemPrompt,
        userPrompt,
        images,
        maxOutputTokens: 8192,
        useSearch,
        signal: controller.signal,
        onChunk: scheduleRender,
        onStatus: (msg) => {
          const t = $('consult-loading-title');
          if (t) t.textContent = msg;
        }
      });
      if (renderTimer) clearTimeout(renderTimer);

      const savedPatient = {
        ...patient,
        paraclinical:
          patient.paraclinical || (images.length ? `[${images.length} ảnh phiếu XN / đơn thuốc đính kèm]` : '')
      };

      const caseObj = {
        id: 'case_' + Date.now(),
        timestamp: formatDateTime(),
        mode,
        modeLabel,
        patient: savedPatient,
        markdown,
        isUpdated: false
      };

      state.currentCase = caseObj;
      const elapsedSec = ((performance.now() - startTime) / 1000).toFixed(1);
      setConsultView('result', { caseObj, sources, elapsedSec, usedWebSearch });
    } catch (err) {
      if (renderTimer) clearTimeout(renderTimer);
      if (err?.name === 'AbortError') {
        if (latestText) {
          const caseObj = {
            id: 'case_' + Date.now(),
            timestamp: formatDateTime(),
            mode,
            modeLabel: `${modeLabel} (Đã dừng sớm)`,
            patient,
            markdown: latestText,
            isUpdated: false
          };
          state.currentCase = caseObj;
          setConsultView('result', { caseObj });
          showToast('Đã dừng theo yêu cầu của bác sĩ.', 'info');
        } else {
          setConsultView('empty');
          showToast('Đã hủy yêu cầu phân tích.', 'info');
        }
      } else {
        setConsultView('error', { message: err.message });
      }
    } finally {
      btn.disabled = false;
      stopRequestTimer('consult');
      state.activeControllers.consult = null;
    }
  }

  async function handleModeBFollowup() {
    if (!state.currentCase) return;
    const newSymptoms = $('followup-symptoms').value.trim();
    if (!newSymptoms) {
      showToast('Vui lòng nhập triệu chứng vừa khai thác được trước khi cập nhật!', 'warning');
      $('followup-symptoms').focus();
      return;
    }

    abortActiveRequest('consult');
    const controller = new AbortController();
    state.activeControllers.consult = controller;
    const startTime = startRequestTimer('consult');
    const useSearch = isLiveGuidelinesEnabled();

    const btn = $('btn-update-diagnosis');
    btn.disabled = true;

    const updatedPatient = {
      ...state.currentCase.patient,
      symptoms: newSymptoms
    };

    $('pt-symptoms').value = newSymptoms;
    updateModeIndicator();

    setConsultView('loading', {
      title: 'Đang tổng hợp dữ liệu cũ + triệu chứng mới & chốt phác đồ...'
    });

    const userPrompt = `DỮ LIỆU BAN ĐẦU (CẬN LÂM SÀNG & CƠ ĐỊA):\n${buildPatientSummaryText(state.currentCase.patient)}\n\nTÓM TẮT PHỄU BIỆN LUẬN BƯỚC 1 ĐÃ GỢI Ý:\n${state.currentCase.markdown.slice(0, 2200)}\n\nTRIỆU CHỨNG LÂM SÀNG / XÉT NGHIỆM BỔ SUNG VỪA KHAI THÁC ĐƯỢC (BƯỚC 2):\n${newSymptoms}`;
    const images = [...state.attachedImages.consult];

    const resultEl = $('consult-result-content');
    let renderTimer = null;
    let latestText = '';
    const scheduleRender = (text) => {
      latestText = text;
      if (!renderTimer) {
        renderTimer = setTimeout(() => {
          renderClinicalMarkdown(resultEl, latestText);
          renderTimer = null;
        }, 75);
      }
    };

    try {
      const { text: markdown, sources, usedWebSearch } = await callGeminiAPI({
        systemPrompt: PROMPT_MODE_B_FOLLOWUP,
        userPrompt,
        images,
        maxOutputTokens: 3200,
        useSearch,
        signal: controller.signal,
        onChunk: scheduleRender
      });
      if (renderTimer) clearTimeout(renderTimer);

      const caseObj = {
        id: 'case_' + Date.now(),
        timestamp: formatDateTime(),
        mode: 'MODE_A',
        modeLabel: 'Đã chốt chẩn đoán (Tổng hợp Bước 1 + Bước 2)',
        patient: updatedPatient,
        markdown,
        isUpdated: true
      };

      state.currentCase = caseObj;
      const elapsedSec = ((performance.now() - startTime) / 1000).toFixed(1);
      setConsultView('result', { caseObj, sources, elapsedSec, usedWebSearch });
      showToast('Đã cập nhật và chốt lại chẩn đoán thành công!', 'success');
    } catch (err) {
      if (renderTimer) clearTimeout(renderTimer);
      if (err?.name === 'AbortError') {
        showToast('Đã dừng cập nhật chẩn đoán.', 'info');
        if (latestText) {
          const caseObj = { ...state.currentCase, markdown: latestText };
          setConsultView('result', { caseObj });
        } else {
          setConsultView('result', { caseObj: state.currentCase });
        }
      } else {
        setConsultView('error', { message: err.message });
      }
    } finally {
      btn.disabled = false;
      stopRequestTimer('consult');
      state.activeControllers.consult = null;
    }
  }

  // ==================== CASE HISTORY (LOCALSTORAGE) ====================
  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE.HISTORY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveHistoryList(list) {
    localStorage.setItem(STORAGE.HISTORY, JSON.stringify(list.slice(0, MAX_HISTORY_ITEMS)));
    updateHistoryBadge();
  }

  function updateHistoryBadge() {
    const count = loadHistory().length;
    const badge = $('history-count-badge');
    if (badge) badge.textContent = String(count);
  }

  function saveCurrentCase() {
    if (!state.currentCase) return;
    const history = loadHistory();
    const existsIdx = history.findIndex((c) => c.id === state.currentCase.id);
    if (existsIdx >= 0) {
      history[existsIdx] = state.currentCase;
      showToast('Đã cập nhật ca bệnh trong lịch sử cục bộ.', 'info');
    } else {
      history.unshift(state.currentCase);
      showToast('Đã lưu ca bệnh vào lịch sử cục bộ!', 'success');
    }
    saveHistoryList(history);
  }

  function renderHistoryDrawer() {
    const container = $('history-list-container');
    const clearAllBtn = $('btn-clear-all-history');
    const history = loadHistory();

    if (clearAllBtn) {
      clearAllBtn.disabled = history.length === 0;
      clearAllBtn.classList.toggle('opacity-40', history.length === 0);
      clearAllBtn.classList.toggle('cursor-not-allowed', history.length === 0);
    }

    if (!history.length) {
      container.innerHTML = `
        <div class="text-center py-12 px-4 text-slate-500">
          <p class="font-semibold text-base text-slate-700 mb-1">Chưa có ca bệnh nào được lưu</p>
          <p class="text-sm">Sau khi hội chẩn, nhấn nút <strong>"Lưu ca bệnh"</strong> để xem lại bất cứ lúc nào.</p>
        </div>`;
      return;
    }

    container.innerHTML = history
      .map((item) => {
        const p = item.patient || {};
        const headerTitle = [
          p.gender || 'Bệnh nhân',
          p.age ? `${p.age} tuổi` : '',
          p.weight ? `${p.weight}kg` : ''
        ]
          .filter(Boolean)
          .join(' • ');
        const snippet = (p.symptoms || p.paraclinical || 'Không có mô tả').slice(0, 120);
        const badgeColor =
          item.mode === 'MODE_B' ? 'bg-teal-100 text-[#0F766E]' : 'bg-[#EBF4FA] text-[#0F4C81]';

        return `
          <div class="p-4 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-[#0F4C81]/40 transition">
            <div class="flex items-start justify-between gap-2 mb-1.5">
              <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${badgeColor}">${escapeHtml(item.modeLabel)}</span>
              <span class="text-xs text-slate-500 shrink-0">${escapeHtml(item.timestamp)}</span>
            </div>
            <div class="font-bold text-slate-800 text-sm mb-1">${escapeHtml(headerTitle)}</div>
            <p class="text-xs sm:text-sm text-slate-600 line-clamp-2 mb-3">${escapeHtml(snippet)}${snippet.length >= 120 ? '...' : ''}</p>
            <div class="flex items-center gap-2">
              <button type="button" data-open-history="${escapeHtml(item.id)}" class="flex-1 py-2 px-3 rounded-lg bg-[#0F4C81] hover:bg-[#0A365C] text-white text-xs sm:text-sm font-semibold transition">
                Mở lại phiếu
              </button>
              <button type="button" data-del-history="${escapeHtml(item.id)}" class="py-2 px-3 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs sm:text-sm font-semibold border border-red-200 transition">
                Xóa
              </button>
            </div>
          </div>`;
      })
      .join('');

    container.querySelectorAll('[data-open-history]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-open-history');
        const found = loadHistory().find((c) => c.id === id);
        if (!found) return;
        const p = found.patient || {};
        $('pt-age').value = p.age || '';
        $('pt-gender').value = p.gender || '';
        $('pt-weight').value = p.weight || '';
        $('pt-history').value = p.history || '';
        $('pt-allergy').value = p.allergy || '';
        $('pt-symptoms').value = p.symptoms || '';
        $('pt-paraclinical').value = p.paraclinical || '';
        updateModeIndicator();
        state.currentCase = found;
        setConsultView('result', { caseObj: found });
        closeHistoryDrawer();
        showToast('Đã tải lại phiếu hội chẩn.', 'info');
      });
    });

    container.querySelectorAll('[data-del-history]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-del-history');
        const nextList = loadHistory().filter((c) => c.id !== id);
        saveHistoryList(nextList);
        renderHistoryDrawer();
        showToast('Đã xóa ca bệnh khỏi lịch sử.', 'info');
      });
    });
  }

  function openHistoryDrawer() {
    renderHistoryDrawer();
    const drawer = $('modal-history');
    drawer.classList.remove('hidden');
    drawer.classList.add('flex');
  }

  function closeHistoryDrawer() {
    const drawer = $('modal-history');
    drawer.classList.add('hidden');
    drawer.classList.remove('flex');
  }

  // ==================== TAB 2: DRUG & DISEASE LOOKUP ====================
  function switchLookupSubtab(subtab) {
    state.lookupSubtab = subtab;
    document.querySelectorAll('.lookup-subtab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.subtab === subtab);
    });
    $('lookup-drug-form-card').classList.toggle('hidden', subtab !== 'drug');
    $('lookup-disease-form-card').classList.toggle('hidden', subtab !== 'disease');
  }

  function setLookupView(view, payload = {}) {
    $('lookup-empty-state').classList.add('hidden');
    $('lookup-loading-state').classList.add('hidden');
    $('lookup-loading-state').classList.remove('flex');
    $('lookup-error-box').classList.add('hidden');
    $('lookup-result-content').classList.add('hidden');
    $('lookup-result-toolbar').classList.add('hidden');
    $('lookup-result-toolbar').classList.remove('flex');
    $('lookup-pop-alert-banner').classList.add('hidden');
    $('drug-mandatory-note').classList.add('hidden');
    $('lookup-sources-box')?.classList.add('hidden');

    if (view === 'empty') {
      $('lookup-empty-state').classList.remove('hidden');
    } else if (view === 'loading') {
      $('lookup-loading-title').textContent = payload.title || 'Đang tra cứu dữ liệu y khoa...';
      $('lookup-loading-state').classList.remove('hidden');
      $('lookup-loading-state').classList.add('flex');
      $('lookup-result-content').innerHTML = '<p class="text-slate-400 italic">Đang hiển thị kết quả trực tiếp từng dòng...</p>';
      $('lookup-result-content').classList.remove('hidden');
    } else if (view === 'error') {
      $('lookup-error-msg').textContent = payload.message || 'Không thể tra cứu.';
      $('lookup-error-box').classList.remove('hidden');
    } else if (view === 'result') {
      const { type, query, filters, markdown, sources, elapsedSec, usedWebSearch } = payload;
      $('lookup-badge').textContent =
        type === 'drug' ? `💊 Dược thư: ${query}` : `🩺 Phác đồ Bệnh lý: ${query}`;

      if (type === 'drug' && filters) {
        const activeTags = [];
        if (filters.elderly) activeTags.push('👴 Người cao tuổi (>65t)');
        if (filters.renal) activeTags.push('🫘 Suy thận');
        if (filters.hepatic) activeTags.push('🫁 Suy gan');
        if (activeTags.length) {
          $('lookup-pop-alert-tags').innerHTML = activeTags
            .map(
              (t) =>
                `<span class="px-3 py-1 rounded-full bg-red-600 text-white text-xs font-bold">${t}</span>`
            )
            .join('');
          $('lookup-pop-alert-banner').classList.remove('hidden');
        }
      }

      renderClinicalMarkdown($('lookup-result-content'), markdown, {
        highlightFilters: type === 'drug' ? filters : null
      });

      $('lookup-result-content').classList.remove('hidden');
      $('lookup-result-toolbar').classList.remove('hidden');
      $('lookup-result-toolbar').classList.add('flex');
      renderGroundingSources('lookup-sources-box', sources, elapsedSec, usedWebSearch);

      if (type === 'drug') {
        $('drug-mandatory-note').classList.remove('hidden');
      }
    }
  }

  async function handleDrugLookup(e) {
    e.preventDefault();
    const query = $('drug-query').value.trim();
    const images = [...state.attachedImages.drug];
    if (!query && !images.length) {
      showToast('Vui lòng nhập tên thuốc hoặc dán/chụp ảnh vỉ thuốc, đơn thuốc!', 'warning');
      $('drug-query').focus();
      return;
    }

    abortActiveRequest('lookup');
    const controller = new AbortController();
    state.activeControllers.lookup = controller;
    const startTime = startRequestTimer('lookup');
    const useSearch = isLiveGuidelinesEnabled();

    const filters = { ...state.popFilters };
    const btn = $('btn-submit-drug');
    btn.disabled = true;

    const displayLabel = query || `Ảnh chụp thuốc/đơn thuốc (${images.length} ảnh)`;
    setLookupView('loading', {
      title: useSearch
        ? `Đang tra cứu & cập nhật dược lý mới cho "${displayLabel}"...`
        : `Đang tra cứu siêu tốc cho "${displayLabel}"...`
    });
    scrollToResultPanel('lookup-result-wrapper');

    const activeNames = [
      filters.elderly ? 'Người cao tuổi (>65t)' : '',
      filters.renal ? 'Suy thận' : '',
      filters.hepatic ? 'Suy gan' : ''
    ].filter(Boolean);

    const userPrompt = query
      ? `Tra cứu nhanh chuẩn dược thư cho: "${query}"${images.length ? ` (kèm ${images.length} ảnh vỉ/hộp/đơn thuốc)` : ''}.${
          activeNames.length ? `\nĐẶC BIỆT LƯU Ý HIỆU CHỈNH LIỀU CHO NHÓM: ${activeNames.join(', ')}.` : ''
        }`
      : `Hãy đọc và phân tích chi tiết ${images.length} ảnh chụp vỉ/hộp thuốc hoặc đơn thuốc đính kèm.${
          activeNames.length ? `\nĐẶC BIỆT LƯU Ý HIỆU CHỈNH LIỀU CHO NHÓM: ${activeNames.join(', ')}.` : ''
        }`;

    const resultEl = $('lookup-result-content');
    let renderTimer = null;
    let latestText = '';
    const scheduleRender = (text) => {
      latestText = text;
      if (!renderTimer) {
        renderTimer = setTimeout(() => {
          renderClinicalMarkdown(resultEl, latestText, { highlightFilters: filters });
          renderTimer = null;
        }, 75);
      }
    };

    try {
      const { text: markdown, sources, usedWebSearch } = await callGeminiAPI({
        systemPrompt: buildDrugSystemPrompt(filters, images.length),
        userPrompt,
        images,
        maxOutputTokens: 8192,
        useSearch,
        signal: controller.signal,
        onChunk: scheduleRender,
        onStatus: (msg) => {
          const t = $('lookup-loading-title');
          if (t) t.textContent = msg;
        }
      });
      if (renderTimer) clearTimeout(renderTimer);

      const elapsedSec = ((performance.now() - startTime) / 1000).toFixed(1);
      state.currentLookup = { type: 'drug', query: displayLabel, filters, markdown, sources, elapsedSec, usedWebSearch };
      setLookupView('result', state.currentLookup);
    } catch (err) {
      if (renderTimer) clearTimeout(renderTimer);
      if (err?.name === 'AbortError') {
        if (latestText) {
          state.currentLookup = { type: 'drug', query: displayLabel, filters, markdown: latestText };
          setLookupView('result', state.currentLookup);
          showToast('Đã dừng tra cứu.', 'info');
        } else {
          setLookupView('empty');
          showToast('Đã hủy tra cứu.', 'info');
        }
      } else {
        setLookupView('error', { message: err.message });
      }
    } finally {
      btn.disabled = false;
      stopRequestTimer('lookup');
      state.activeControllers.lookup = null;
    }
  }

  async function handleDiseaseLookup(e) {
    e.preventDefault();
    const query = $('disease-query').value.trim();
    const images = [...state.attachedImages.disease];
    if (!query && !images.length) {
      showToast('Vui lòng nhập tên bệnh lý hoặc dán/chụp ảnh phiếu kết quả!', 'warning');
      $('disease-query').focus();
      return;
    }

    abortActiveRequest('lookup');
    const controller = new AbortController();
    state.activeControllers.lookup = controller;
    const startTime = startRequestTimer('lookup');
    const useSearch = isLiveGuidelinesEnabled();

    const btn = $('btn-submit-disease');
    btn.disabled = true;

    const displayLabel = query || `Ảnh phiếu chẩn đoán (${images.length} ảnh)`;
    setLookupView('loading', {
      title: useSearch
        ? `Đang cập nhật phác đồ mới nhất cho "${displayLabel}"...`
        : `Đang tra cứu phác đồ cho "${displayLabel}"...`
    });
    scrollToResultPanel('lookup-result-wrapper');

    const userPrompt = query
      ? `Tóm tắt tiêu chuẩn chẩn đoán và phác đồ điều trị cập nhật mới nhất cho bệnh lý: "${query}"${images.length ? ` (kèm ${images.length} ảnh đính kèm)` : ''}.`
      : `Hãy đọc ${images.length} ảnh phiếu chẩn đoán/xét nghiệm đính kèm và trình bày tiêu chuẩn chẩn đoán + phác đồ điều trị cập nhật mới nhất.`;

    const resultEl = $('lookup-result-content');
    let renderTimer = null;
    let latestText = '';
    const scheduleRender = (text) => {
      latestText = text;
      if (!renderTimer) {
        renderTimer = setTimeout(() => {
          renderClinicalMarkdown(resultEl, latestText);
          renderTimer = null;
        }, 75);
      }
    };

    try {
      const { text: markdown, sources, usedWebSearch } = await callGeminiAPI({
        systemPrompt: buildDiseaseSystemPrompt(images.length),
        userPrompt,
        images,
        maxOutputTokens: 8192,
        useSearch,
        signal: controller.signal,
        onChunk: scheduleRender,
        onStatus: (msg) => {
          const t = $('lookup-loading-title');
          if (t) t.textContent = msg;
        }
      });
      if (renderTimer) clearTimeout(renderTimer);

      const elapsedSec = ((performance.now() - startTime) / 1000).toFixed(1);
      state.currentLookup = { type: 'disease', query: displayLabel, filters: null, markdown, sources, elapsedSec, usedWebSearch };
      setLookupView('result', state.currentLookup);
    } catch (err) {
      if (renderTimer) clearTimeout(renderTimer);
      if (err?.name === 'AbortError') {
        if (latestText) {
          state.currentLookup = { type: 'disease', query: displayLabel, filters: null, markdown: latestText };
          setLookupView('result', state.currentLookup);
          showToast('Đã dừng tra cứu.', 'info');
        } else {
          setLookupView('empty');
          showToast('Đã hủy tra cứu.', 'info');
        }
      } else {
        setLookupView('error', { message: err.message });
      }
    } finally {
      btn.disabled = false;
      stopRequestTimer('lookup');
      state.activeControllers.lookup = null;
    }
  }

  // ==================== TAB 3: OFFLINE CLINICAL CALCULATORS ====================

  // 1. eGFR — CKD-EPI 2021 (Race-free Creatinine)
  function calculateEGFR() {
    const scrRaw = parseFloat($('calc-scr').value);
    const unit = $('calc-scr-unit').value;
    const age = parseFloat($('calc-egfr-age').value);
    const sex = $('calc-egfr-sex').value;
    const box = $('egfr-result-box');

    if (!(scrRaw > 0) || !(age >= 18 && age <= 120)) {
      box.className = 'mt-auto rounded-xl p-4 bg-slate-50 border border-slate-200 transition';
      box.innerHTML = `<div class="text-sm text-slate-500">Nhập Creatinin (&gt; 0) và Tuổi (18–120 tuổi) để tính eGFR theo CKD-EPI 2021.</div>`;
      return;
    }

    const scrMg = unit === 'umol' ? scrRaw / 88.4 : scrRaw;
    const isFemale = sex === 'female';
    const kappa = isFemale ? 0.7 : 0.9;
    const alpha = isFemale ? -0.241 : -0.302;
    const sexFactor = isFemale ? 1.012 : 1.0;

    const ratio = scrMg / kappa;
    const egfr =
      142 *
      Math.pow(Math.min(ratio, 1), alpha) *
      Math.pow(Math.max(ratio, 1), -1.2) *
      Math.pow(0.9938, age) *
      sexFactor;

    const egfrRounded = Math.round(egfr * 10) / 10;

    let stage, desc, note, boxClass, badgeClass;
    if (egfr >= 90) {
      stage = 'G1';
      desc = 'Bình thường hoặc cao (≥ 90)';
      note = 'Chức năng lọc cầu thận bình thường (nếu không có tổn thương thận/albumin niệu).';
      boxClass = 'bg-emerald-50 border-emerald-300 text-emerald-950';
      badgeClass = 'bg-emerald-600 text-white';
    } else if (egfr >= 60) {
      stage = 'G2';
      desc = 'Giảm nhẹ (60–89)';
      note = 'Theo dõi định kỳ; cân nhắc kiểm tra thêm tỷ số Albumin/Creatinin niệu (uACR).';
      boxClass = 'bg-teal-50 border-teal-300 text-teal-950';
      badgeClass = 'bg-teal-600 text-white';
    } else if (egfr >= 45) {
      stage = 'G3a';
      desc = 'Giảm nhẹ đến trung bình (45–59)';
      note = 'Lưu ý hiệu chỉnh liều một số thuốc thải trừ qua thận; tránh NSAIDs & thuốc độc thận.';
      boxClass = 'bg-amber-50 border-amber-300 text-amber-950';
      badgeClass = 'bg-amber-600 text-white';
    } else if (egfr >= 30) {
      stage = 'G3b';
      desc = 'Giảm trung bình đến nặng (30–44)';
      note = 'Bắt buộc rà soát hiệu chỉnh liều (Metformin, kháng sinh, NOACs...); cân nhắc hội chẩn Thận học.';
      boxClass = 'bg-orange-50 border-orange-400 text-orange-950';
      badgeClass = 'bg-orange-600 text-white';
    } else if (egfr >= 15) {
      stage = 'G4';
      desc = 'Giảm nặng (15–29)';
      note = 'Chống chỉ định nhiều thuốc (VD: Metformin); cần quản lý chuyên khoa Thận & chuẩn bị điều trị thay thế.';
      boxClass = 'bg-red-50 border-red-400 text-red-950';
      badgeClass = 'bg-red-600 text-white';
    } else {
      stage = 'G5';
      desc = 'Suy thận giai đoạn cuối (< 15)';
      note = 'Cảnh báo nguy kịch: cần hội chẩn Thận nhân tạo / lọc màng bụng & hiệu chỉnh chặt mọi thuốc dùng.';
      boxClass = 'bg-rose-100 border-rose-600 text-rose-950';
      badgeClass = 'bg-rose-800 text-white';
    }

    const otherUnitText =
      unit === 'umol'
        ? `SCr ≈ ${scrMg.toFixed(2)} mg/dL`
        : `SCr ≈ ${(scrRaw * 88.4).toFixed(1)} µmol/L`;

    box.className = `mt-auto rounded-xl p-4 border-2 transition ${boxClass}`;
    box.innerHTML = `
      <div class="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <div>
          <span class="text-3xl font-extrabold tracking-tight">${egfrRounded.toFixed(1)}</span>
          <span class="text-sm font-semibold ml-1">mL/phút/1.73m²</span>
        </div>
        <span class="px-3 py-1 rounded-full text-xs sm:text-sm font-bold ${badgeClass}">Giai đoạn ${stage}</span>
      </div>
      <div class="text-sm font-bold mb-1">${desc} <span class="font-normal opacity-75">(${otherUnitText})</span></div>
      <p class="text-xs sm:text-sm opacity-90 leading-relaxed">${note}</p>
    `;
  }

  // 2. BMI & Ideal Body Weight (Asia-Pacific IDI & WPRO)
  function calculateBMI() {
    const heightCm = parseFloat($('calc-height').value);
    const weightKg = parseFloat($('calc-weight').value);
    const sex = $('calc-bmi-sex').value;
    const box = $('bmi-result-box');

    if (!(heightCm >= 50 && heightCm <= 250) || !(weightKg > 0 && weightKg <= 400)) {
      box.className = 'mt-auto rounded-xl p-4 bg-slate-50 border border-slate-200 transition';
      box.innerHTML = `<div class="text-sm text-slate-500">Nhập Chiều cao (50–250 cm) và Cân nặng (kg) để xem phân loại chuẩn Châu Á – Thái Bình Dương.</div>`;
      return;
    }

    const hM = heightCm / 100;
    const bmi = weightKg / (hM * hM);
    const minHealthy = 18.5 * hM * hM;
    const maxHealthy = 22.9 * hM * hM;

    // Devine IBW (fallback to BMI 21 for height < 152.4 cm)
    const inches = heightCm / 2.54;
    let ibw;
    let ibwLabel;
    if (inches >= 60) {
      ibw = (sex === 'male' ? 50 : 45.5) + 2.3 * (inches - 60);
      ibwLabel = 'Cân nặng lý tưởng (Devine)';
    } else {
      ibw = 21.0 * hM * hM;
      ibwLabel = 'Cân nặng mục tiêu (BMI 21)';
    }

    let category, boxClass, badgeClass, deltaText;
    if (bmi < 18.5) {
      category = 'Thiếu cân (Gầy)';
      boxClass = 'bg-sky-50 border-sky-300 text-sky-950';
      badgeClass = 'bg-sky-600 text-white';
      deltaText = `Cần tăng tối thiểu +${(minHealthy - weightKg).toFixed(1)} kg để đạt ngưỡng bình thường.`;
    } else if (bmi < 23.0) {
      category = 'Bình thường';
      boxClass = 'bg-emerald-50 border-emerald-300 text-emerald-950';
      badgeClass = 'bg-emerald-600 text-white';
      deltaText = 'Cân nặng đang nằm trong khoảng lý tưởng theo chuẩn Châu Á – Thái Bình Dương.';
    } else if (bmi < 25.0) {
      category = 'Thừa cân (Tiền béo phì)';
      boxClass = 'bg-amber-50 border-amber-300 text-amber-950';
      badgeClass = 'bg-amber-600 text-white';
      deltaText = `Gợi ý giảm khoảng ${(weightKg - maxHealthy).toFixed(1)} kg để về ngưỡng BMI ≤ 22.9.`;
    } else if (bmi < 30.0) {
      category = 'Béo phì độ I';
      boxClass = 'bg-orange-50 border-orange-400 text-orange-950';
      badgeClass = 'bg-orange-600 text-white';
      deltaText = `Gợi ý giảm ${(weightKg - maxHealthy).toFixed(1)} kg (mục tiêu bước đầu giảm 5–10% cân nặng: -${(weightKg * 0.05).toFixed(1)} đến -${(weightKg * 0.1).toFixed(1)} kg).`;
    } else {
      category = 'Béo phì độ II';
      boxClass = 'bg-red-50 border-red-400 text-red-950';
      badgeClass = 'bg-red-600 text-white';
      deltaText = `Nguy cơ tim mạch – chuyển hóa cao. Cần giảm ${(weightKg - maxHealthy).toFixed(1)} kg để về ngưỡng bình thường.`;
    }

    box.className = `mt-auto rounded-xl p-4 border-2 transition ${boxClass}`;
    box.innerHTML = `
      <div class="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <div>
          <span class="text-3xl font-extrabold tracking-tight">${bmi.toFixed(1)}</span>
          <span class="text-sm font-semibold ml-1">kg/m²</span>
        </div>
        <span class="px-3 py-1 rounded-full text-xs sm:text-sm font-bold ${badgeClass}">${category}</span>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs sm:text-sm font-semibold mb-1.5">
        <div>🎯 Khoảng mục tiêu (BMI 18.5–22.9): <strong>${minHealthy.toFixed(1)} – ${maxHealthy.toFixed(1)} kg</strong></div>
        <div>⚖️ ${ibwLabel}: <strong>${ibw.toFixed(1)} kg</strong></div>
      </div>
      <p class="text-xs sm:text-sm opacity-90">${deltaText}</p>
    `;
  }

  // 3. Weight-based Drug Dosing Calculator
  function calculateWeightDose() {
    const dosePerKg = parseFloat($('calc-dose-per-kg').value);
    const weightKg = parseFloat($('calc-dose-weight').value);
    const freq = parseInt($('calc-dose-freq').value, 10);
    const box = $('dose-result-box');

    if (!(dosePerKg > 0) || !(weightKg > 0) || !(freq >= 1 && freq <= 24)) {
      box.className = 'mt-auto rounded-xl p-4 bg-slate-50 border border-slate-200 transition';
      box.innerHTML = `<div class="text-sm text-slate-500">Nhập liều khuyến cáo (mg/kg/ngày), cân nặng (kg) và số lần chia/ngày (&ge; 1).</div>`;
      return;
    }

    const totalDaily = dosePerKg * weightKg;
    const perDose = totalDaily / freq;
    const intervalHours = 24 / freq;
    const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('vi-VN') : Number(n.toFixed(2)).toLocaleString('vi-VN'));

    box.className = 'mt-auto rounded-xl p-4 border-2 bg-[#EBF4FA] border-[#0F4C81]/40 text-[#0A365C] transition';
    box.innerHTML = `
      <div class="grid grid-cols-2 gap-3 mb-2">
        <div class="bg-white rounded-xl p-3 border border-[#0F4C81]/15">
          <div class="text-xs font-bold uppercase text-slate-500">Tổng liều / ngày</div>
          <div class="text-2xl font-extrabold text-[#0F4C81] mt-0.5">${fmt(totalDaily)} <span class="text-sm font-semibold">mg/ngày</span></div>
        </div>
        <div class="bg-white rounded-xl p-3 border border-[#0D9488]/25">
          <div class="text-xs font-bold uppercase text-slate-500">Liều mỗi lần dùng</div>
          <div class="text-2xl font-extrabold text-[#0D9488] mt-0.5">${fmt(perDose)} <span class="text-sm font-semibold">mg/lần</span></div>
        </div>
      </div>
      <div class="text-xs sm:text-sm text-slate-700">
        Chia <strong>${freq} lần/ngày</strong> (cách nhau mỗi ~<strong>${Number.isInteger(intervalHours) ? intervalHours : intervalHours.toFixed(1)} giờ</strong>).
        <em>Luôn đối chiếu liều tối đa/ngày của từng hoạt chất trước khi kê đơn.</em>
      </div>
    `;
  }

  // 4. Bidirectional Lab Unit Converters
  function initLabConverters() {
    const pairs = [
      { si: 'conv-glu-si', us: 'conv-glu-us', factor: 18.0182, siDec: 2, usDec: 1 }, // mmol/L -> mg/dL
      { si: 'conv-cr-si', us: 'conv-cr-us', factor: 1 / 88.4, siDec: 1, usDec: 2 }, // µmol/L -> mg/dL
      { si: 'conv-chol-si', us: 'conv-chol-us', factor: 38.67, siDec: 2, usDec: 1 }, // mmol/L -> mg/dL
      { si: 'conv-tg-si', us: 'conv-tg-us', factor: 88.57, siDec: 2, usDec: 1 } // mmol/L -> mg/dL
    ];

    pairs.forEach(({ si, us, factor, siDec, usDec }) => {
      const siEl = $(si);
      const usEl = $(us);

      siEl.addEventListener('input', () => {
        const val = parseFloat(siEl.value);
        if (Number.isNaN(val) || val < 0) {
          usEl.value = '';
          return;
        }
        usEl.value = (val * factor).toFixed(usDec);
      });

      usEl.addEventListener('input', () => {
        const val = parseFloat(usEl.value);
        if (Number.isNaN(val) || val < 0) {
          siEl.value = '';
          return;
        }
        siEl.value = (val / factor).toFixed(siDec);
      });
    });

    $('btn-reset-converters').addEventListener('click', () => {
      pairs.forEach(({ si, us }) => {
        $(si).value = '';
        $(us).value = '';
      });
      showToast('Đã đặt lại các ô quy đổi xét nghiệm.', 'info');
    });
  }

  // 5. CURB-65 Score (CAP Severity)
  function calculateCURB65() {
    const checks = document.querySelectorAll('.curb-check');
    let score = 0;
    checks.forEach((c) => {
      if (c.checked) score += parseInt(c.value, 10) || 1;
    });
    const box = $('curb-result-box');
    if (!box) return;

    let level, advice, boxClass, badgeClass;
    if (score <= 1) {
      level = 'Nguy cơ thấp (Tử vong 30 ngày ~1.5%)';
      advice = 'Hướng xử trí: Phù hợp điều trị ngoại trú (nếu không có chống chỉ định xã hội/SpO2 ổn định).';
      boxClass = 'bg-emerald-50 border-emerald-300 text-emerald-950';
      badgeClass = 'bg-emerald-600 text-white';
    } else if (score === 2) {
      level = 'Nguy cơ trung bình (Tử vong 30 ngày ~9.2%)';
      advice = 'Hướng xử trí: Cân nhắc nhập viện điều trị nội trú ngắn hạn hoặc theo dõi ngoại trú rất sát.';
      boxClass = 'bg-amber-50 border-amber-300 text-amber-950';
      badgeClass = 'bg-amber-600 text-white';
    } else {
      level = score >= 4 ? 'Nguy cơ rất cao (Tử vong 30 ngày ≥ 22%)' : 'Nguy cơ cao (Tử vong 30 ngày ~22%)';
      advice =
        score >= 4
          ? 'Hướng xử trí: Viêm phổi nặng — Nhập viện ngay và cân nhắc chuyển Khoa Hồi sức tích cực (ICU).'
          : 'Hướng xử trí: Nhập viện điều trị nội trú, đánh giá tiêu chuẩn ICU và dùng kháng sinh đường tĩnh mạch sớm.';
      boxClass = 'bg-red-50 border-red-400 text-red-950';
      badgeClass = 'bg-red-600 text-white';
    }

    box.className = `mt-auto rounded-xl p-4 border-2 transition ${boxClass}`;
    box.innerHTML = `
      <div class="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
        <div><span class="text-3xl font-extrabold">${score}</span><span class="text-sm font-semibold ml-1">/ 5 điểm</span></div>
        <span class="px-3 py-1 rounded-full text-xs sm:text-sm font-bold ${badgeClass}">${level}</span>
      </div>
      <p class="text-xs sm:text-sm opacity-95">${advice}</p>
    `;
  }

  // 6. CHA2DS2-VASc Score (Atrial Fibrillation Stroke Risk)
  function calculateCHADS() {
    const checks = document.querySelectorAll('.chads-check');
    let score = 0;
    checks.forEach((c) => {
      if (c.checked) score += parseInt(c.dataset.pts, 10) || 0;
    });
    const isFemale = $('chads-female')?.checked || false;
    const nonSexScore = isFemale ? score - 1 : score;
    const box = $('chads-result-box');
    if (!box) return;

    let badge, advice, boxClass, badgeClass;
    if (nonSexScore === 0) {
      badge = 'Nguy cơ thấp';
      advice = isFemale
        ? 'Nữ giới 1 điểm (chỉ riêng yếu tố giới tính): Không khuyến cáo thuốc kháng đông thường quy (ESC).'
        : 'Nam giới 0 điểm: Nguy cơ đột quỵ rất thấp, không cần dùng thuốc kháng đông (ESC).';
      boxClass = 'bg-emerald-50 border-emerald-300 text-emerald-950';
      badgeClass = 'bg-emerald-600 text-white';
    } else if (nonSexScore === 1) {
      badge = 'Nguy cơ trung bình — Cân nhắc OAC';
      advice = 'Khuyến cáo ESC (Class IIa): Nên cân nhắc kháng đông đường uống (ưu tiên NOACs) sau khi đánh giá nguy cơ xuất huyết (HAS-BLED) và ý kiến người bệnh.';
      boxClass = 'bg-amber-50 border-amber-300 text-amber-950';
      badgeClass = 'bg-amber-600 text-white';
    } else {
      badge = 'Nguy cơ cao — Chỉ định kháng đông (Class I)';
      advice = 'Khuyến cáo mạnh (ESC Class I): Chỉ định thuốc kháng đông đường uống (ưu tiên NOACs hơn kháng vitamin K nếu không có van tim cơ học/hẹp hai lá vừa–nặng).';
      boxClass = 'bg-red-50 border-red-400 text-red-950';
      badgeClass = 'bg-red-600 text-white';
    }

    box.className = `mt-auto rounded-xl p-4 border-2 transition ${boxClass}`;
    box.innerHTML = `
      <div class="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
        <div><span class="text-3xl font-extrabold">${score}</span><span class="text-sm font-semibold ml-1">/ 9 điểm</span></div>
        <span class="px-3 py-1 rounded-full text-xs sm:text-sm font-bold ${badgeClass}">${badge}</span>
      </div>
      <p class="text-xs sm:text-sm opacity-95">${advice}</p>
    `;
  }

  // 7. Child-Pugh Score (Cirrhosis Severity)
  function calculateChildPugh() {
    const ids = ['cp-enceph', 'cp-ascites', 'cp-bili', 'cp-alb', 'cp-inr'];
    let score = 0;
    ids.forEach((id) => {
      score += parseInt($(id)?.value || '1', 10);
    });
    const box = $('child-result-box');
    if (!box) return;

    let cls, desc, advice, boxClass, badgeClass;
    if (score <= 6) {
      cls = 'Child-Pugh A';
      desc = 'Xơ gan còn bù (5–6 điểm)';
      advice = 'Tiên lượng sống 1 năm ~100%, 2 năm ~85%. Đa số thuốc chuyển hóa qua gan còn dung nạp tốt nhưng vẫn cần theo dõi định kỳ.';
      boxClass = 'bg-emerald-50 border-emerald-300 text-emerald-950';
      badgeClass = 'bg-emerald-600 text-white';
    } else if (score <= 9) {
      cls = 'Child-Pugh B';
      desc = 'Suy giảm chức năng gan đáng kể (7–9 điểm)';
      advice = 'Tiên lượng sống 1 năm ~80%, 2 năm ~60%. Cần hiệu chỉnh liều rõ rệt hoặc tránh các thuốc chuyển hóa mạnh qua gan / gây độc gan.';
      boxClass = 'bg-amber-50 border-amber-300 text-amber-950';
      badgeClass = 'bg-amber-600 text-white';
    } else {
      cls = 'Child-Pugh C';
      desc = 'Xơ gan mất bù nặng (10–15 điểm)';
      advice = 'Tiên lượng nặng (sống 1 năm ~45%). Chống chỉ định nhiều thuốc (NSAIDs, một số NOACs/statin liều cao...); quản lý biến chứng & đánh giá ghép gan.';
      boxClass = 'bg-red-50 border-red-400 text-red-950';
      badgeClass = 'bg-red-600 text-white';
    }

    box.className = `mt-auto rounded-xl p-4 border-2 transition ${boxClass}`;
    box.innerHTML = `
      <div class="flex flex-wrap items-baseline justify-between gap-2 mb-1">
        <div><span class="text-3xl font-extrabold">${score}</span><span class="text-sm font-semibold ml-1">/ 15 điểm</span></div>
        <span class="px-3 py-1 rounded-full text-xs sm:text-sm font-bold ${badgeClass}">${cls}</span>
      </div>
      <div class="text-sm font-bold mb-1">${desc}</div>
      <p class="text-xs sm:text-sm opacity-95">${advice}</p>
    `;
  }

  // 8. Wells Score for DVT
  function calculateWellsDVT() {
    const checks = document.querySelectorAll('.wells-check');
    let score = 0;
    checks.forEach((c) => {
      if (c.checked) score += parseInt(c.dataset.pts, 10) || 0;
    });
    const box = $('wells-result-box');
    if (!box) return;

    let risk, advice, boxClass, badgeClass;
    if (score <= 0) {
      risk = 'Nguy cơ thấp (~5% DVT)';
      advice = 'Định hướng: Làm xét nghiệm D-dimer độ nhạy cao — nếu âm tính có thể loại trừ DVT an toàn.';
      boxClass = 'bg-emerald-50 border-emerald-300 text-emerald-950';
      badgeClass = 'bg-emerald-600 text-white';
    } else if (score <= 2) {
      risk = score === 2 ? 'Nguy cơ trung bình–cao (≥2: Khả năng có DVT)' : 'Nguy cơ trung bình (~17% DVT)';
      advice = 'Định hướng: Làm D-dimer độ nhạy cao hoặc chỉ định Siêu âm Doppler tĩnh mạch chi dưới (ưu tiên Siêu âm ngay nếu ≥ 2 điểm).';
      boxClass = 'bg-amber-50 border-amber-300 text-amber-950';
      badgeClass = 'bg-amber-600 text-white';
    } else {
      risk = 'Nguy cơ cao (~53% DVT)';
      advice = 'Định hướng: Chỉ định Siêu âm Doppler tĩnh mạch chi dưới ngay lập tức (không dùng D-dimer đơn độc để loại trừ).';
      boxClass = 'bg-red-50 border-red-400 text-red-950';
      badgeClass = 'bg-red-600 text-white';
    }

    box.className = `mt-auto rounded-xl p-4 border-2 transition ${boxClass}`;
    box.innerHTML = `
      <div class="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
        <div><span class="text-3xl font-extrabold">${score}</span><span class="text-sm font-semibold ml-1">điểm</span></div>
        <span class="px-3 py-1 rounded-full text-xs sm:text-sm font-bold ${badgeClass}">${risk}</span>
      </div>
      <p class="text-xs sm:text-sm opacity-95">${advice}</p>
    `;
  }

  function initClinicalScores() {
    // CURB-65
    document.querySelectorAll('.curb-check').forEach((el) => el.addEventListener('change', calculateCURB65));
    $('btn-reset-curb')?.addEventListener('click', () => {
      document.querySelectorAll('.curb-check').forEach((el) => (el.checked = false));
      calculateCURB65();
    });
    calculateCURB65();

    // CHA2DS2-VASc (ensure Age >=75 and Age 65-74 are mutually exclusive)
    $('chads-age75')?.addEventListener('change', (e) => {
      if (e.target.checked && $('chads-age65')) $('chads-age65').checked = false;
      calculateCHADS();
    });
    $('chads-age65')?.addEventListener('change', (e) => {
      if (e.target.checked && $('chads-age75')) $('chads-age75').checked = false;
      calculateCHADS();
    });
    document.querySelectorAll('.chads-check').forEach((el) => {
      if (el.id !== 'chads-age75' && el.id !== 'chads-age65') {
        el.addEventListener('change', calculateCHADS);
      }
    });
    $('btn-reset-chads')?.addEventListener('click', () => {
      document.querySelectorAll('.chads-check').forEach((el) => (el.checked = false));
      calculateCHADS();
    });
    calculateCHADS();

    // Child-Pugh
    document.querySelectorAll('.child-select').forEach((el) => el.addEventListener('change', calculateChildPugh));
    $('btn-reset-child')?.addEventListener('click', () => {
      document.querySelectorAll('.child-select').forEach((el) => (el.value = '1'));
      calculateChildPugh();
    });
    calculateChildPugh();

    // Wells DVT
    document.querySelectorAll('.wells-check').forEach((el) => el.addEventListener('change', calculateWellsDVT));
    $('btn-reset-wells')?.addEventListener('click', () => {
      document.querySelectorAll('.wells-check').forEach((el) => (el.checked = false));
      calculateWellsDVT();
    });
    calculateWellsDVT();
  }

  // ==================== CLIPBOARD & PRINT ====================
  async function copyTextToClipboard(text, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(successMsg, 'success');
    } catch {
      showToast('Không thể sao chép tự động. Vui lòng bôi đen và sao chép thủ công.', 'warning');
    }
  }

  function triggerPrint(modeClass) {
    document.body.classList.remove('printing-consult', 'printing-lookup');
    document.body.classList.add(modeClass);
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-consult', 'printing-lookup');
    }, 500);
  }

  // ==================== FONT SIZE ACCESSIBILITY ====================
  function applyFontSize(size) {
    const clamped = Math.max(16, Math.min(20, size));
    state.fontSize = clamped;
    document.documentElement.style.setProperty('--base-font-size', `${clamped}px`);
    localStorage.setItem(STORAGE.FONT_SIZE, String(clamped));
    const resetBtn = $('btn-font-reset');
    if (resetBtn) {
      resetBtn.textContent = `${Math.round((clamped / 17) * 100)}%`;
    }
  }

  // ==================== TAB NAVIGATION ====================
  function switchMainTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-nav-btn').forEach((btn) => {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `panel-${tabName}`);
    });
  }

  // ==================== PWA REGISTRATION & SMART INSTALL ====================
  function detectDeviceEnv() {
    const ua = navigator.userAgent || '';
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isInAppBrowser = /Zalo|FBAN|FBAV|FB_IAB|Messenger|Instagram|Line|MicroMessenger|TikTok/i.test(ua);
    return { isStandalone, isIOS, isAndroid, isInAppBrowser, isMobile: isIOS || isAndroid };
  }

  function openInstallGuideModal() {
    const env = detectDeviceEnv();
    const modal = $('modal-install-guide');
    if (!modal) return;

    $('install-inapp-warning')?.classList.toggle('hidden', !env.isInAppBrowser);
    $('install-native-action')?.classList.toggle('hidden', !state.deferredInstallPrompt);

    // Highlight matching OS guide card
    const iosCard = $('guide-ios-card');
    const androidCard = $('guide-android-card');
    $('badge-ios-device')?.classList.toggle('hidden', !env.isIOS);
    $('badge-android-device')?.classList.toggle('hidden', !env.isAndroid);

    if (iosCard) {
      iosCard.className = env.isIOS
        ? 'p-4 rounded-xl border-2 border-[#0F4C81] bg-[#EBF4FA]/60 space-y-2'
        : 'p-4 rounded-xl border-2 border-slate-200 bg-white space-y-2';
    }
    if (androidCard) {
      androidCard.className = env.isAndroid
        ? 'p-4 rounded-xl border-2 border-[#0D9488] bg-teal-50/70 space-y-2'
        : 'p-4 rounded-xl border-2 border-slate-200 bg-white space-y-2';
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeInstallGuideModal() {
    const modal = $('modal-install-guide');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  async function triggerInstallFlow() {
    const env = detectDeviceEnv();
    if (state.deferredInstallPrompt && !env.isInAppBrowser) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        showToast('Đang cài đặt ứng dụng ra màn hình chính!', 'success');
        $('btn-install-pwa')?.classList.add('hidden');
        $('mobile-install-banner')?.classList.add('hidden');
        closeInstallGuideModal();
      }
      state.deferredInstallPrompt = null;
      return;
    }
    openInstallGuideModal();
  }

  function initPWA() {
    const env = detectDeviceEnv();
    if (env.isIOS) {
      document.body.classList.add('is-ios-device');
    }

    // Cảnh báo hổ phách nổi bật trên cùng nếu mở trong trình duyệt phụ của Zalo / Messenger / Facebook
    const inAppBanner = $('inapp-browser-banner');
    if (env.isInAppBrowser && inAppBanner) {
      inAppBanner.classList.remove('hidden');
    }
    $('btn-copy-inapp-url')?.addEventListener('click', () => {
      const shareUrl = location.protocol === 'file:'
        ? 'https://nguyenxuanhanhdr.github.io/cdss/'
        : location.href.split('#')[0];
      copyTextToClipboard(shareUrl, 'Đã sao chép đường link! Hãy mở Chrome hoặc Safari rồi dán vào thanh địa chỉ.');
    });

    // Theo dõi trạng thái mạng Wi-Fi / 4G-5G / Offline theo thời gian thực
    updateNetworkStatusBadge(false);
    window.addEventListener('online', () => updateNetworkStatusBadge(true));
    window.addEventListener('offline', () => updateNetworkStatusBadge(true));

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Silent fallback when opened via file:// protocol
      });
    }

    const installBtn = $('btn-install-pwa');
    const mobileBanner = $('mobile-install-banner');

    // Hide install UI if already running as installed standalone app
    if (env.isStandalone) {
      installBtn?.classList.add('hidden');
      mobileBanner?.classList.add('hidden');
    } else if (env.isMobile && !sessionStorage.getItem('cdss_banner_dismissed')) {
      if (env.isInAppBrowser && $('mobile-install-banner-text')) {
        $('mobile-install-banner-text').innerHTML =
          'Đang mở trong <strong>Zalo/Facebook</strong> — Nhấn <strong>Cài ngay</strong> để xem cách mở bằng Chrome/Safari và cài App!';
      }
      mobileBanner?.classList.remove('hidden');
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      if (installBtn && !env.isStandalone) {
        installBtn.classList.remove('hidden');
        installBtn.classList.add('inline-flex');
      }
      $('install-native-action')?.classList.remove('hidden');
    });

    window.addEventListener('appinstalled', () => {
      state.deferredInstallPrompt = null;
      installBtn?.classList.add('hidden');
      mobileBanner?.classList.add('hidden');
      closeInstallGuideModal();
      showToast('Đã cài đặt Trợ Lý CDSS ra màn hình chính thành công!', 'success');
    });

    installBtn?.addEventListener('click', triggerInstallFlow);
    $('btn-banner-install')?.addEventListener('click', triggerInstallFlow);
    $('btn-trigger-native-install')?.addEventListener('click', triggerInstallFlow);

    $('btn-dismiss-banner')?.addEventListener('click', () => {
      mobileBanner?.classList.add('hidden');
      sessionStorage.setItem('cdss_banner_dismissed', '1');
    });

    $('btn-close-install-guide')?.addEventListener('click', closeInstallGuideModal);
    $('modal-install-guide')?.addEventListener('click', (e) => {
      if (e.target === $('modal-install-guide')) closeInstallGuideModal();
    });

    $('btn-copy-app-url')?.addEventListener('click', () => {
      const shareUrl = location.protocol === 'file:'
        ? 'https://nguyenxuanhanhdr.github.io/cdss/'
        : location.href.split('#')[0];
      copyTextToClipboard(shareUrl, 'Đã sao chép link ứng dụng! Hãy dán vào Chrome hoặc Safari.');
    });
  }

  // ==================== EVENT BINDINGS & INIT ====================
  function init() {
    // Restore font size
    const savedFont = parseInt(localStorage.getItem(STORAGE.FONT_SIZE) || '17', 10);
    applyFontSize(Number.isNaN(savedFont) ? 17 : savedFont);

    $('btn-font-dec')?.addEventListener('click', () => applyFontSize(state.fontSize - 1));
    $('btn-font-reset')?.addEventListener('click', () => applyFontSize(17));
    $('btn-font-inc')?.addEventListener('click', () => applyFontSize(state.fontSize + 1));

    // Main Tabs
    document.querySelectorAll('.tab-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchMainTab(btn.dataset.tab));
    });

    // Settings Modal
    updateApiStatusIndicator();
    $('btn-open-settings').addEventListener('click', openSettingsModal);
    $('btn-close-settings').addEventListener('click', closeSettingsModal);
    $('modal-settings').addEventListener('click', (e) => {
      if (e.target === $('modal-settings')) closeSettingsModal();
    });
    document.querySelectorAll('.btn-open-settings-inline').forEach((btn) => {
      btn.addEventListener('click', openSettingsModal);
    });

    $('btn-toggle-key-vis').addEventListener('click', () => {
      const inp = $('input-api-key');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    $('btn-save-settings').addEventListener('click', async () => {
      const key = cleanApiKey($('input-api-key').value);
      const selectedModel = $('select-gemini-model').value || 'auto';
      const selectedSpeed = $('select-speed-mode')?.value || 'fast';
      $('input-api-key').value = key;

      const formatErr = validateApiKeyFormat(key);
      if (formatErr) {
        showSettingsStatus(`❌ ${formatErr}`, true);
        return;
      }

      const btn = $('btn-save-settings');
      btn.disabled = true;
      btn.textContent = 'Đang kiểm tra kết nối...';

      if (!navigator.onLine) {
        localStorage.setItem(STORAGE.API_KEY, key);
        localStorage.setItem(STORAGE.MODEL, selectedModel);
        localStorage.setItem(STORAGE.SPEED_MODE, selectedSpeed);
        updateApiStatusIndicator();
        btn.disabled = false;
        btn.textContent = '✅ Kiểm tra & Lưu cấu hình';
        showSettingsStatus('📡 Đang Offline: đã lưu tạm API Key hợp lệ (định dạng AIza...), hệ thống sẽ tự đồng bộ model khi có sóng 4G/Wi-Fi.', false);
        setTimeout(closeSettingsModal, 1000);
        return;
      }

      showSettingsStatus('⏳ Đang xác thực API Key & gửi tín hiệu kiểm thử thực tế qua mạng hiện tại (Wi-Fi / 4G-5G)...', false);

      try {
        const models = await fetchAvailableGeminiModels(key);
        populateModelDropdown(models, selectedModel);

        // Gửi 1 gói tin kiểm thử thực tế qua mạng hiện tại (tự động xoay vòng Auto-Fallback) trước khi xác nhận lưu
        await callGeminiAPI({
          systemPrompt: 'Trả lời ngắn gọn đúng 2 từ: "San sang".',
          userPrompt: 'Ping',
          maxOutputTokens: 64,
          useSearch: false,
          overrideKey: key,
          overrideModel: selectedModel
        });

        localStorage.setItem(STORAGE.API_KEY, key);
        localStorage.setItem(STORAGE.MODEL, selectedModel);
        localStorage.setItem(STORAGE.SPEED_MODE, selectedSpeed);
        updateApiStatusIndicator();

        const resolved = localStorage.getItem(STORAGE.RESOLVED_MODEL) || models[0]?.id || selectedModel;
        showSettingsStatus(
          `✅ Kiểm tra kết nối thành công và đã lưu cấu hình! Mô hình sẵn sàng: ${resolved} (${models.length} mô hình khả dụng).`,
          false
        );
        showToast(`✅ Đã kiểm tra & lưu API Key thành công (${resolved})!`, 'success');
        setTimeout(closeSettingsModal, 1000);
      } catch (err) {
        showSettingsStatus(`❌ Không thể xác thực API Key: ${err.message}`, true);
      } finally {
        btn.disabled = false;
        btn.textContent = '✅ Kiểm tra & Lưu cấu hình';
      }
    });

    $('btn-refresh-models')?.addEventListener('click', async () => {
      const key = cleanApiKey($('input-api-key').value);
      if (!key) {
        showSettingsStatus('Vui lòng dán API Key trước khi quét danh sách mô hình.', true);
        return;
      }
      const btn = $('btn-refresh-models');
      btn.disabled = true;
      btn.textContent = 'Đang quét...';
      showSettingsStatus('Đang tải danh sách mô hình Gemini khả dụng cho API Key của bạn...', false);
      try {
        const models = await fetchAvailableGeminiModels(key);
        if (!models.length) {
          showSettingsStatus('Không tìm thấy mô hình Gemini tạo văn bản nào khả dụng với Key này.', true);
        } else {
          populateModelDropdown(models, 'auto');
          showSettingsStatus(
            `✅ Tìm thấy ${models.length} mô hình khả dụng! Đề xuất tốt nhất: ${models[0].id}. Hãy nhấn "Lưu cấu hình".`,
            false
          );
        }
      } catch (err) {
        showSettingsStatus(`❌ ${err.message}`, true);
      } finally {
        btn.disabled = false;
        btn.textContent = '🔄 Quét Model từ Key';
      }
    });

    $('btn-test-api').addEventListener('click', async () => {
      const key = cleanApiKey($('input-api-key').value);
      const model = $('select-gemini-model').value || 'auto';
      $('input-api-key').value = key;
      const formatErr = validateApiKeyFormat(key);
      if (formatErr) {
        showSettingsStatus(`❌ ${formatErr}`, true);
        return;
      }
      const btn = $('btn-test-api');
      btn.disabled = true;
      btn.textContent = 'Đang kiểm tra...';
      showSettingsStatus('⏳ Đang quét mô hình tương thích và gửi tín hiệu kiểm tra qua mạng hiện tại...', false);
      try {
        await callGeminiAPI({
          systemPrompt: 'Trả lời ngắn gọn 2 từ: "San sang".',
          userPrompt: 'Ping',
          maxOutputTokens: 64,
          useSearch: false,
          overrideKey: key,
          overrideModel: model
        });
        const resolved = localStorage.getItem(STORAGE.RESOLVED_MODEL) || model;
        showSettingsStatus(`✅ Kết nối thành công với mô hình "${resolved}"! Bạn có thể nhấn "Kiểm tra & Lưu cấu hình".`, false);
      } catch (err) {
        showSettingsStatus(`❌ ${err.message}`, true);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Thử kết nối';
      }
    });

    $('btn-clear-api').addEventListener('click', () => {
      localStorage.removeItem(STORAGE.API_KEY);
      localStorage.removeItem(STORAGE.DISCOVERED_MODELS);
      localStorage.removeItem(STORAGE.RESOLVED_MODEL);
      $('input-api-key').value = '';
      populateModelDropdown([], 'auto');
      updateApiStatusIndicator();
      showSettingsStatus('Đã xóa API Key khỏi trình duyệt.', false);
      showToast('Đã xóa API Key khỏi thiết bị.', 'info');
    });

    // Tab 1: Demo buttons & Form
    document.querySelectorAll('.btn-demo').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = DEMO_CASES[btn.dataset.demo];
        if (!d) return;
        clearAttachedImages('consult');
        $('pt-age').value = d.age;
        $('pt-gender').value = d.gender;
        $('pt-weight').value = d.weight;
        $('pt-history').value = d.history;
        $('pt-allergy').value = d.allergy;
        $('pt-symptoms').value = d.symptoms;
        $('pt-paraclinical').value = d.paraclinical;
        updateModeIndicator();
        showToast(`Đã nạp dữ liệu ${btn.textContent.trim()}. Nhấn "Phân tích" để chạy hội chẩn!`, 'info');
      });
    });

    ['pt-symptoms', 'pt-paraclinical'].forEach((id) => {
      $(id).addEventListener('input', updateModeIndicator);
    });

    $('btn-clear-case').addEventListener('click', () => {
      $('consult-form').reset();
      clearAttachedImages('consult');
      updateModeIndicator();
      state.currentCase = null;
      setConsultView('empty');
      showToast('Đã xóa trắng biểu mẫu ca bệnh.', 'info');
    });

    // Live guidelines toggle + Abort buttons + Image paste/upload/camera
    const liveToggle = $('toggle-live-guidelines');
    if (liveToggle) {
      const savedLive = localStorage.getItem(STORAGE.LIVE_GUIDELINES);
      liveToggle.checked = savedLive === null ? true : savedLive === 'true';
      liveToggle.addEventListener('change', () => {
        localStorage.setItem(STORAGE.LIVE_GUIDELINES, liveToggle.checked ? 'true' : 'false');
        showToast(
          liveToggle.checked
            ? '🌐 Đã bật tự động cập nhật tiến bộ Y Dược & Phác đồ mới nhất.'
            : '⚡ Đã tắt quét web trực tuyến — chế độ trả lời siêu tốc 2–4 giây.',
          'info'
        );
      });
    }

    $('btn-abort-consult')?.addEventListener('click', () => abortActiveRequest('consult'));
    $('btn-abort-lookup')?.addEventListener('click', () => abortActiveRequest('lookup'));
    initImageControls();

    $('consult-form').addEventListener('submit', handleConsultSubmit);
    $('btn-update-diagnosis').addEventListener('click', handleModeBFollowup);

    // Tab 1 Utilities: Save, Copy, Print, History
    updateHistoryBadge();
    $('btn-save-case').addEventListener('click', saveCurrentCase);

    $('btn-copy-case').addEventListener('click', () => {
      if (!state.currentCase) return;
      const fullText = `PHIẾU HỘI CHẨN LÂM SÀNG (CDSS) — ${state.currentCase.timestamp}\n${state.currentCase.modeLabel}\n\nTHÔNG TIN CA BỆNH:\n${buildPatientSummaryText(state.currentCase.patient)}\n\n${state.currentCase.markdown}\n\n---\nHệ thống Hỗ trợ Quyết định Lâm sàng (CDSS) — Phát triển bởi Dr Xuân Hạnh`;
      copyTextToClipboard(fullText, 'Đã sao chép toàn bộ phiếu hội chẩn!');
    });

    $('btn-print-case').addEventListener('click', () => {
      if (!state.currentCase) return;
      triggerPrint('printing-consult');
    });

    $('btn-open-history').addEventListener('click', openHistoryDrawer);
    $('btn-close-history').addEventListener('click', closeHistoryDrawer);
    $('modal-history').addEventListener('click', (e) => {
      if (e.target === $('modal-history')) closeHistoryDrawer();
    });
    $('btn-clear-all-history').addEventListener('click', () => {
      if (!loadHistory().length) return;
      if (confirm('Bạn có chắc chắn muốn xóa toàn bộ lịch sử ca bệnh đã lưu trên trình duyệt này không?')) {
        saveHistoryList([]);
        renderHistoryDrawer();
        showToast('Đã xóa toàn bộ lịch sử ca bệnh.', 'info');
      }
    });

    // Tab 2: Sub-tabs, Chips, Population Filters, Forms
    document.querySelectorAll('.lookup-subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchLookupSubtab(btn.dataset.subtab));
    });

    document.querySelectorAll('.drug-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $('drug-query').value = chip.dataset.drug;
        $('drug-query').focus();
      });
    });

    document.querySelectorAll('.disease-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $('disease-query').value = chip.dataset.disease;
        $('disease-query').focus();
      });
    });

    document.querySelectorAll('.pop-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.filter;
        state.popFilters[key] = !state.popFilters[key];
        btn.classList.toggle('active', state.popFilters[key]);
        btn.setAttribute('aria-pressed', String(state.popFilters[key]));

        // If a drug result is already displayed, re-highlight immediately!
        if (state.currentLookup && state.currentLookup.type === 'drug') {
          setLookupView('result', {
            ...state.currentLookup,
            filters: { ...state.popFilters }
          });
        }
      });
    });

    $('drug-lookup-form').addEventListener('submit', handleDrugLookup);
    $('disease-lookup-form').addEventListener('submit', handleDiseaseLookup);

    $('btn-copy-lookup').addEventListener('click', () => {
      if (!state.currentLookup) return;
      const footerNote =
        state.currentLookup.type === 'drug'
          ? '\n\n* Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền.'
          : '';
      copyTextToClipboard(
        `${state.currentLookup.markdown}${footerNote}\n\n---\nHệ thống Hỗ trợ Quyết định Lâm sàng (CDSS) — Phát triển bởi Dr Xuân Hạnh`,
        'Đã sao chép kết quả tra cứu!'
      );
    });

    $('btn-print-lookup').addEventListener('click', () => {
      if (!state.currentLookup) return;
      triggerPrint('printing-lookup');
    });

    // Tab 3: Offline Calculators (Instant real-time)
    ['calc-scr', 'calc-scr-unit', 'calc-egfr-age', 'calc-egfr-sex'].forEach((id) => {
      $(id).addEventListener('input', calculateEGFR);
      $(id).addEventListener('change', calculateEGFR);
    });

    ['calc-height', 'calc-weight', 'calc-bmi-sex'].forEach((id) => {
      $(id).addEventListener('input', calculateBMI);
      $(id).addEventListener('change', calculateBMI);
    });

    ['calc-dose-per-kg', 'calc-dose-weight', 'calc-dose-freq'].forEach((id) => {
      $(id).addEventListener('input', calculateWeightDose);
    });

    document.querySelectorAll('.freq-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        $('calc-dose-freq').value = pill.dataset.freq;
        calculateWeightDose();
      });
    });

    initLabConverters();
    initClinicalScores();

    // ESC key closes open modals
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSettingsModal();
        closeHistoryDrawer();
        closeInstallGuideModal();
      }
    });

    // PWA Init
    initPWA();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
