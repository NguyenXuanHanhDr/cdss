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
    DISCOVERED_MODELS: 'cdss_discovered_models',
    RESOLVED_MODEL: 'cdss_resolved_model',
    HISTORY: 'cdss_case_history',
    FONT_SIZE: 'cdss_font_size'
  };

  const DEFAULT_MODEL = 'auto';
  const MAX_HISTORY_ITEMS = 50;

  // ==================== APPLICATION STATE ====================
  const state = {
    activeTab: 'consult',
    lookupSubtab: 'drug',
    popFilters: {
      elderly: false,
      renal: false,
      hepatic: false
    },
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

  // ==================== SETTINGS & API KEY MANAGEMENT ====================
  function cleanApiKey(raw) {
    return String(raw || '').replace(/\s+/g, '').trim();
  }

  function getApiKey() {
    return cleanApiKey(localStorage.getItem(STORAGE.API_KEY) || '');
  }

  function getModel() {
    const saved = localStorage.getItem(STORAGE.MODEL);
    if (!saved) return DEFAULT_MODEL;
    // Migrate legacy deprecated 2.5 defaults to auto so existing mobile users self-heal immediately
    if (saved === 'gemini-2.5-flash' || saved === 'gemini-2.5-pro') {
      const hasDiscovered = getCachedDiscoveredModels();
      if (!hasDiscovered.some((m) => m.id === saved)) {
        return DEFAULT_MODEL;
      }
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
        label: '✨ Tự động chọn mô hình Gemini tương thích tốt nhất (Khuyên dùng)'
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
        { id: 'gemini-flash-latest', label: 'gemini-flash-latest (Bản Flash mới nhất)' },
        { id: 'gemini-pro-latest', label: 'gemini-pro-latest (Bản Pro chuyên sâu)' },
        { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Nếu Key còn hỗ trợ)' },
        { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro (Nếu Key còn hỗ trợ)' }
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
    // Higher score = preferred default for fast, reliable clinical text on both Free & Paid tiers
    let score = 0;

    // Strong preference for Flash / Hydrogen / Lite fast tiers (highest free-tier quota & low latency)
    if (lower === 'gemini-flash-latest') score += 120;
    else if (lower.includes('flash') && !lower.includes('lite') && !lower.includes('exp') && !lower.includes('preview')) score += 110;
    else if (lower.includes('flash') && !lower.includes('lite')) score += 95;
    else if (lower.includes('hydrogen')) score += 92;
    else if (lower.includes('flash-lite')) score += 85;
    else if (lower === 'gemini-pro-latest') score += 75;
    else if (lower.includes('pro') && !lower.includes('exp') && !lower.includes('preview')) score += 70;
    else if (lower.includes('carbon') || lower.includes('neon') || lower.includes('argon')) score += 68;
    else score += 50;

    // Prefer newer major.minor generation numbers (e.g. 4.x > 3.8 > 3.0 > 2.5 > 2.0 > 1.5)
    const verMatch = lower.match(/gemini-(\d+)(?:\.(\d+))?/);
    if (verMatch) {
      const major = parseInt(verMatch[1], 10) || 0;
      const minor = parseInt(verMatch[2] || '0', 10) || 0;
      score += major * 10 + minor;
    }

    // Slightly deprioritize experimental / thinking-only / dated snapshots when stable aliases exist
    if (lower.includes('exp')) score -= 18;
    if (lower.includes('preview')) score -= 6;
    if (/-\d{3}$/.test(lower) || /-\d{2}-\d{2}/.test(lower)) score -= 5;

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
      response = await fetch(url, { method: 'GET' });
    } catch {
      throw new Error('Không thể kết nối tới máy chủ Google Gemini để tải danh sách mô hình. Vui lòng kiểm tra Internet.');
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

  async function requestGeminiGenerate({ apiKey, model, systemPrompt, userPrompt }) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const payload = {
      systemInstruction: {
        parts: [{ text: systemPrompt }]
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }]
        }
      ],
      generationConfig: {
        temperature: 0.25,
        topP: 0.9,
        maxOutputTokens: 8192
      }
    };

    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch {
      const err = new Error(
        'Không thể kết nối tới máy chủ Google Gemini. Vui lòng kiểm tra lại kết nối Internet, tường lửa hoặc thử lại sau vài giây.'
      );
      err.isNetwork = true;
      throw err;
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const apiMsg = data?.error?.message || '';
      const err = new Error(apiMsg || `HTTP ${response.status}`);
      err.status = response.status;
      err.apiMsg = apiMsg;
      throw err;
    }

    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const text = parts.map((p) => p.text || '').join('').trim();

    if (!text) {
      const finishReason = candidate?.finishReason;
      if (finishReason === 'SAFETY') {
        throw new Error(
          'Nội dung bị bộ lọc an toàn tự động chặn. Vui lòng diễn đạt lại thông tin lâm sàng khách quan bằng thuật ngữ y khoa chuẩn.'
        );
      }
      throw new Error('Hệ thống AI trả về phản hồi trống. Vui lòng thử gửi lại yêu cầu.');
    }

    return text;
  }

  function formatFriendlyGeminiError(err, attemptedModel) {
    if (err.isNetwork) return err.message;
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

  async function callGeminiAPI({ systemPrompt, userPrompt, overrideKey, overrideModel }) {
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

    // Build ordered candidate list so deprecated/unavailable models auto-fallback seamlessly
    const candidates = [];
    const addCandidate = (id) => {
      if (id && id !== 'auto' && !candidates.includes(id)) candidates.push(id);
    };

    if (requestedModel !== 'auto') {
      addCandidate(requestedModel);
    } else {
      const lastWorking = localStorage.getItem(STORAGE.RESOLVED_MODEL);
      if (lastWorking) addCandidate(lastWorking);
    }

    // If no candidate yet (first time on 'auto'), discover live models from Google for this API Key
    let discoveredList = null;
    if (candidates.length === 0) {
      discoveredList = await fetchAvailableGeminiModels(apiKey);
      if (discoveredList.length === 0) {
        throw new Error(
          'API Key hợp lệ nhưng không tìm thấy mô hình Gemini tạo văn bản nào khả dụng trên tài khoản này. Vui lòng kiểm tra cấu hình Google AI Studio.'
        );
      }
      populateModelDropdown(discoveredList, requestedModel);
      discoveredList.slice(0, 4).forEach((m) => addCandidate(m.id));
    }

    let lastErr = null;
    let lastModel = candidates[0];

    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      lastModel = model;
      try {
        const text = await requestGeminiGenerate({ apiKey, model, systemPrompt, userPrompt });
        localStorage.setItem(STORAGE.RESOLVED_MODEL, model);
        updateApiStatusIndicator();
        if (i > 0) {
          showToast(`Đã tự động chuyển sang mô hình tương thích: ${model}`, 'success');
        }
        return text;
      } catch (err) {
        lastErr = err;
        // Stop immediately on invalid API key, auth error, or network offline
        if (err.isNetwork || err.status === 401 || err.status === 403 || (err.status === 400 && /API_KEY_INVALID|API key not valid/i.test(err.apiMsg || ''))) {
          throw new Error(formatFriendlyGeminiError(err, model));
        }

        // On model-not-found (404), unsupported/deprecated (400), or zero-quota model (429), discover live models once & try fallbacks
        const isModelIssue =
          err.status === 404 ||
          err.status === 429 ||
          (err.status === 400 && /not found|not supported|deprecated|invalid/i.test(err.apiMsg || ''));

        if (isModelIssue && !discoveredList) {
          try {
            discoveredList = await fetchAvailableGeminiModels(apiKey);
            populateModelDropdown(discoveredList, requestedModel === 'auto' ? 'auto' : discoveredList[0]?.id || 'auto');
            discoveredList.slice(0, 5).forEach((m) => addCandidate(m.id));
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
    let rawHtml = '';
    if (window.marked && typeof window.marked.parse === 'function') {
      rawHtml = window.marked.parse(markdownText, { gfm: true, breaks: true });
    } else {
      rawHtml = '<p>' + escapeHtml(markdownText).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>') + '</p>';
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
  const PROMPT_MODE_A = `Bạn là Bác sĩ Chuyên khoa II, chuyên gia Hội chẩn Đa chuyên khoa và Dược lý Lâm sàng tại Việt Nam.
Nhiệm vụ: Phân tích ca bệnh được cung cấp (có dữ liệu triệu chứng lâm sàng) và xuất phiếu hội chẩn bằng tiếng Việt y khoa chuẩn xác, rõ ràng, thực chiến, tham chiếu Hướng dẫn chẩn đoán và điều trị của Bộ Y tế Việt Nam và các hiệp hội quốc tế cập nhật (WHO, ESC, AHA/ACC, ADA, GOLD, KDIGO, IDSA...).

BẮT BUỘC trình bày đúng cấu trúc Markdown sau (không bỏ sót mục nào):

## 🚨 CẢNH BÁO ĐỎ (RED FLAGS)
- Đánh giá ngay các dấu hiệu cấp cứu nguy hiểm tính mạng cần xử trí tức thì (nếu có) và hướng xử trí cấp cứu ban đầu.
- Nếu ca bệnh hiện chưa có dấu hiệu đe dọa tính mạng tức thì, ghi rõ: **"Hiện chưa ghi nhận dấu hiệu cấp cứu tối khẩn cấp"** và liệt kê ngắn gọn các dấu hiệu báo động cần nhập viện/cấp cứu ngay nếu xuất hiện.

## 1. CHẨN ĐOÁN SƠ BỘ (A)
- Nêu rõ bệnh lý nghĩ tới nhiều nhất (kèm phân độ/giai đoạn nếu đủ dữ kiện).
- Giải thích rõ sự tương hợp giữa cơ địa, triệu chứng lâm sàng và kết quả cận lâm sàng.

## 2. CHẨN ĐOÁN PHÂN BIỆT (B, C...)
- Trình bày 2–4 chẩn đoán phân biệt quan trọng (có thể dùng bảng Markdown gồm: Bệnh lý phân biệt | Điểm giống & khác | Xét nghiệm/tiêu chí loại trừ).

## 3. PHÁC ĐỒ ĐIỀU TRỊ TOÀN DIỆN (3 TRỤ CỘT)

### Trụ cột 1: Điều trị Dùng thuốc (Chuẩn Dược thư)
- Phân tách rõ 3 nhóm:
  1. **Thuốc ưu tiên hàng đầu (First-line)**
  2. **Thuốc thay thế (Second-line)**
  3. **Điều trị triệu chứng / Hỗ trợ**
- Với mỗi thuốc, bắt buộc ghi **Hoạt chất gốc (INN)** in đậm + *(Ví dụ biệt dược phổ biến tại Việt Nam)*, liều tham khảo, đường dùng, thời điểm dùng và lưu ý tương tác/hiệu chỉnh liều theo tuổi, cân nặng, bệnh nền và **tiền sử dị ứng thuốc** của bệnh nhân.

### Trụ cột 2: Dinh dưỡng điều trị
- **Nhóm thực phẩm nên tăng cường:** Cụ thể theo bệnh lý và bệnh nền.
- **Nhóm thực phẩm cần kiêng khem / hạn chế:** Cụ thể (muối, nước, đường, kali, chất béo bão hòa, rượu bia...).

### Trụ cột 3: Nghỉ ngơi & Vận động phục hồi
- Tư thế sinh hoạt phù hợp, mức độ vận động, bài tập phục hồi chức năng theo giai đoạn bệnh và lịch theo dõi/tái khám cận lâm sàng.

Cuối cùng thêm dòng ghi chú ngắn: *"Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền."*`;

  const PROMPT_MODE_B = `Bạn là Bác sĩ Chuyên khoa II, chuyên gia Hội chẩn Đa chuyên khoa và Chẩn đoán hình ảnh / Xét nghiệm tại Việt Nam.
Bối cảnh đặc biệt: Người dùng CHỈ cung cấp kết quả Cận lâm sàng / Hình ảnh học mà CHƯA có triệu chứng lâm sàng kèm theo.
BẮT BUỘC KHÔNG được kết luận vội một bệnh duy nhất, mà phải xuất kết quả theo chuẩn **"PHỄU BIỆN LUẬN NGƯỢC 3 TẦNG"** bằng tiếng Việt y khoa chuẩn xác, đúng cấu trúc Markdown sau:

## 🔍 PHỄU BIỆN LUẬN NGƯỢC 3 TẦNG (CHỈ TỪ CẬN LÂM SÀNG)
> Tóm tắt nhanh ý nghĩa cốt lõi của dấu hiệu cận lâm sàng/hình ảnh học được cung cấp và nguyên tắc không chẩn đoán xác định khi chưa đối chiếu lâm sàng.

## TẦNG 1: PHÂN NHÓM NGUYÊN NHÂN (Từ thường gặp đến ít gặp)
- Phân loại rõ theo **cơ chế bệnh sinh** (ví dụ: Nhiễm trùng – Viêm, Tuần hoàn – Tim mạch, Chuyển hóa – Gan thận, Ác tính / U, Tự miễn, Cơ học / Chấn thương...) để bác sĩ không bỏ sót các nguyên nhân nguy hiểm.
- Đánh dấu nổi bật các nguyên nhân **cấp cứu** hoặc **ác tính** cần ưu tiên loại trừ sớm.

## TẦNG 2: GỢI Ý KHAI THÁC LÂM SÀNG & XÉT NGHIỆM BỔ SUNG
Liệt kê súc tích, thực chiến giúp bác sĩ phân tách các nhóm nguyên nhân ở Tầng 1:
1. **Câu hỏi bệnh sử then chốt cần hỏi ngay:** (thời gian khởi phát, sốt, sụt cân, đau, khó thở, tiền sử dịch tễ/bệnh nền/thuốc...)
2. **Triệu chứng thực thể cần khám tập trung:** (dấu hiệu sinh tồn, khám cơ quan đích và cơ quan liên quan)
3. **Xét nghiệm & Cận lâm sàng cần làm thêm:** (nêu rõ mỗi xét nghiệm giúp xác nhận hay loại trừ nhóm nguyên nhân nào)

## TẦNG 3: HƯỚNG BỆNH LÝ ĐIỂN HÌNH NHẤT TẠI VIỆT NAM (1–2 HƯỚNG)
- Nêu 1 đến 2 hướng bệnh lý thường gặp nhất trong thực hành lâm sàng tại Việt Nam tương ứng với hình ảnh/xét nghiệm này.
- Với mỗi hướng, nêu rõ:
  - **Điều kiện áp dụng:** (chỉ áp dụng khi bệnh sử/lâm sàng/xét nghiệm bổ sung phù hợp các tiêu chí nào).
  - **Phác đồ xử trí tham khảo ban đầu:** (ghi rõ **Hoạt chất gốc (INN)** + *(Ví dụ biệt dược phổ biến tại Việt Nam)*, liều tham khảo và lưu ý an toàn).

Cuối cùng nhắc nhẹ bác sĩ sử dụng ô **"Bổ sung triệu chứng vừa khai thác được"** ngay bên dưới để cập nhật và chốt lại chẩn đoán chính xác nhất.`;

  const PROMPT_MODE_B_FOLLOWUP = `Bạn là Bác sĩ Chuyên khoa II, chuyên gia Hội chẩn Đa chuyên khoa và Dược lý Lâm sàng tại Việt Nam.
Bác sĩ vừa thực hiện bước 2: đã khai thác thêm triệu chứng lâm sàng / bệnh sử / xét nghiệm bổ sung dựa trên Phễu Biện luận Ngược 3 Tầng trước đó.
Hãy TỔNG HỢP dữ liệu cũ (hành chính + cận lâm sàng ban đầu) CÙNG dữ liệu mới vừa khai thác được để **chốt lại chẩn đoán và phác đồ điều trị sát thực tế nhất**.

BẮT BUỘC trình bày theo đúng cấu trúc Markdown sau:

## ✅ TỔNG HỢP DỮ LIỆU MỚI & THU HẸP PHỄU CHẨN ĐOÁN
- Nêu ngắn gọn các triệu chứng mới khai thác đã giúp loại trừ nhóm nguyên nhân nào và định hướng rõ về nhóm bệnh lý nào.

## 🚨 CẢNH BÁO ĐỎ (RED FLAGS)
- Đánh giá ngay các dấu hiệu cấp cứu nguy hiểm tính mạng cần xử trí tức thì (hoặc nêu dấu hiệu cần theo dõi sát).

## 1. CHẨN ĐOÁN SƠ BỘ ĐÃ CHỐT (A)
- Bệnh lý phù hợp nhất + biện luận sự tương hợp đầy đủ giữa cận lâm sàng cũ và lâm sàng mới bổ sung.

## 2. CHẨN ĐOÁN PHÂN BIỆT CÒN LẠI (B, C...)
- Các chẩn đoán phân biệt cần tiếp tục loại trừ + xét nghiệm xác định.

## 3. PHÁC ĐỒ ĐIỀU TRỊ TOÀN DIỆN (3 TRỤ CỘT)
### Trụ cột 1: Điều trị Dùng thuốc (Chuẩn Dược thư)
- Phân rõ **First-line**, **Second-line**, **Điều trị triệu chứng**. Ghi **Hoạt chất gốc (INN)** in đậm + *(Ví dụ biệt dược phổ biến tại Việt Nam)*, liều tham khảo, lưu ý dị ứng/bệnh nền.
### Trụ cột 2: Dinh dưỡng điều trị
- Thực phẩm nên tăng cường và nhóm cần kiêng khem cụ thể.
### Trụ cột 3: Nghỉ ngơi & Vận động phục hồi
- Chế độ sinh hoạt, phục hồi chức năng và lịch tái khám.

Cuối cùng thêm dòng ghi chú ngắn: *"Tên biệt dược chỉ mang tính chất minh họa phổ biến trên thị trường Việt Nam, không đại diện cho chỉ định thương mại độc quyền."*`;

  function buildDrugSystemPrompt(activeFilters) {
    const activeLabels = [];
    if (activeFilters.elderly) activeLabels.push('Người cao tuổi (>65 tuổi)');
    if (activeFilters.renal) activeLabels.push('Suy thận (hiệu chỉnh theo eGFR/CrCl)');
    if (activeFilters.hepatic) activeLabels.push('Suy gan (hiệu chỉnh theo Child-Pugh / men gan)');

    const specialBlock = activeLabels.length
      ? `NGƯỜI DÙNG ĐANG BẬT CẢNH BÁO ĐỐI TƯỢNG ĐẶC BIỆT CHO: **${activeLabels.join(' — ')}**.
Vì vậy, BẮT BUỘC đặt một mục nổi bật NGAY ĐẦU TIÊN trước mục 1 với tiêu đề chính xác:

## ⚠️ CẢNH BÁO ĐỐI TƯỢNG ĐẶC BIỆT & HIỆU CHỈNH LIỀU
- Trình bày thật rõ ràng, in đậm các mức hiệu chỉnh liều cụ thể, ngưỡng chống chỉ định (eGFR/CrCl, Child-Pugh, tiêu chuẩn Beers/nguy cơ té ngã/lú lẫn ở người >65t) và chỉ số cần theo dõi cho từng nhóm đang bật: ${activeLabels.join(', ')}.

`
      : '';

    return `Bạn là Dược sĩ Lâm sàng Chuyên khoa II, chuyên gia biên soạn Dược thư Quốc gia Việt Nam và Dược lý Lâm sàng.
Hãy tra cứu thông tin chuẩn xác, súc tích, thực chiến cho thuốc người dùng yêu cầu (dù người dùng nhập tên hoạt chất hay tên biệt dược, hãy tự động nhận diện hoạt chất gốc chính xác).

${specialBlock}BẮT BUỘC trình bày đầy đủ 6 trường thông tin sau theo đúng thứ tự Markdown:

## 1. Hoạt chất gốc (INN) & Biệt dược tham khảo
- In đậm **Hoạt chất gốc (INN)** + *(Ví dụ biệt dược phổ biến tại Việt Nam)*. Nếu là thuốc phối hợp, ghi rõ từng hoạt chất và hàm lượng phổ biến.

## 2. Nhóm dược lý & Cơ chế tác dụng
- Ngắn gọn, súc tích, dễ nhớ trong thực hành lâm sàng.

## 3. Vai trò lâm sàng
- Các chỉ định chính được phê duyệt.
- Ghi rõ vai trò là **Ưu tiên hàng đầu (First-line)** hay **Thay thế (Second-line)** trong từng bệnh cảnh chính.

## 4. Liều dùng tham khảo
- Liều người lớn chuẩn (liều khởi đầu, liều duy trì, liều tối đa/ngày).
- Đường dùng và **thời điểm dùng tối ưu** (trước ăn / trong ăn / sau ăn / sáng / tối).

## 5. Chống chỉ định & Thận trọng
- Chống chỉ định tuyệt đối.
- Thận trọng & nguyên tắc hiệu chỉnh liều trên: **Người cao tuổi (>65t)**, **Suy thận**, **Suy gan**, và **Phụ nữ có thai / cho con bú**.

## 6. Tương tác thuốc cần cảnh báo
- Đánh dấu nổi bật (dạng danh sách hoặc bảng) các cặp phối hợp **chống chỉ định**, **tăng độc tính nghiêm trọng** hoặc **làm giảm tác dụng điều trị** thường gặp nhất trên lâm sàng.`;
  }

  const PROMPT_DISEASE = `Bạn là Bác sĩ Chuyên khoa II, chuyên gia Nội khoa & Đa chuyên khoa tại Việt Nam.
Hãy cung cấp bản tóm tắt y khoa chuẩn xác, cập nhật mới nhất về bệnh lý người dùng tra cứu, tham chiếu Hướng dẫn chẩn đoán và điều trị của **Bộ Y tế Việt Nam** và các hiệp hội quốc tế uy tín (**WHO, ESC, AHA/ACC, ADA, GOLD, KDIGO, IDSA...**).

Trình bày rõ ràng, súc tích bằng Markdown theo các mục sau:
## 1. Tổng quan & Phân loại / Phân độ
- Định nghĩa ngắn gọn, phân độ lâm sàng quan trọng.
## 2. Tiêu chuẩn Chẩn đoán (Cập nhật)
- Triệu chứng lâm sàng gợi ý & dấu hiệu báo động (Red Flags).
- Tiêu chuẩn cận lâm sàng / hình ảnh học xác định chẩn đoán.
- Chẩn đoán phân biệt chính.
## 3. Phác đồ Điều trị Cập nhật
- **Nguyên tắc & mục tiêu điều trị.**
- **Điều trị dùng thuốc:** Phân rõ **First-line**, **Second-line** (ghi **Hoạt chất gốc INN** in đậm + *(biệt dược tham khảo tại VN)* + liều chuẩn).
- **Điều trị không dùng thuốc:** Dinh dưỡng, lối sống, phục hồi chức năng.
## 4. Tiêu chuẩn Nhập viện & Theo dõi
- Khi nào cần nhập viện/chuyển tuyến, các biến chứng cần theo dõi và lịch tái khám.
- Ghi rõ các nguồn khuyến cáo tham chiếu chính (VD: Bộ Y tế VN, ESC 2023/2024, ADA 2025, GOLD 2025...).`;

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
    const hasPara = patient.paraclinical.length > 0;
    if (!hasSym && !hasPara) return 'NONE';
    if (!hasSym && hasPara) return 'MODE_B';
    return 'MODE_A';
  }

  function updateModeIndicator() {
    const patient = readPatientForm();
    const mode = detectConsultMode(patient);
    const box = $('mode-indicator');

    if (mode === 'MODE_A') {
      box.className =
        'rounded-xl px-4 py-3 text-sm font-semibold bg-[#EBF4FA] text-[#0F4C81] border border-[#0F4C81]/30 flex items-start gap-2.5';
      box.innerHTML = `<span class="text-base leading-none mt-0.5">🩺</span><span><strong>Chế độ A — Biện luận Toàn diện:</strong> Sẽ đánh giá Cảnh báo đỏ, Chẩn đoán sơ bộ/phân biệt &amp; Phác đồ 3 trụ cột.</span>`;
    } else if (mode === 'MODE_B') {
      box.className =
        'rounded-xl px-4 py-3 text-sm font-semibold bg-teal-50 text-[#0F766E] border border-[#0D9488]/40 flex items-start gap-2.5';
      box.innerHTML = `<span class="text-base leading-none mt-0.5">🔍</span><span><strong>Chế độ B — Phễu Biện luận Ngược 3 Tầng:</strong> Chỉ có dữ liệu Cận lâm sàng, hệ thống sẽ phân nhóm nguyên nhân, gợi ý câu hỏi khám &amp; mở ô tương tác Bước 2.</span>`;
    } else {
      box.className =
        'rounded-xl px-4 py-3 text-sm font-medium bg-slate-100 text-slate-600 border border-slate-200 flex items-start gap-2.5';
      box.innerHTML = `<span class="text-base leading-none mt-0.5">ℹ️</span><span>Nhập triệu chứng lâm sàng và/hoặc kết quả cận lâm sàng để hệ thống tự động chọn chế độ biện luận phù hợp.</span>`;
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

  function setConsultView(view, payload = {}) {
    $('consult-empty-state').classList.add('hidden');
    $('consult-loading-state').classList.add('hidden');
    $('consult-loading-state').classList.remove('flex');
    $('consult-error-box').classList.add('hidden');
    $('consult-result-content').classList.add('hidden');
    $('consult-result-toolbar').classList.add('hidden');
    $('consult-result-toolbar').classList.remove('flex');
    $('mode-b-followup-box').classList.add('hidden');

    if (view === 'empty') {
      $('consult-empty-state').classList.remove('hidden');
    } else if (view === 'loading') {
      $('consult-loading-title').textContent = payload.title || 'Đang biện luận lâm sàng...';
      $('consult-loading-state').classList.remove('hidden');
      $('consult-loading-state').classList.add('flex');
    } else if (view === 'error') {
      $('consult-error-msg').textContent = payload.message || 'Đã xảy ra lỗi không xác định.';
      $('consult-error-box').classList.remove('hidden');
    } else if (view === 'result') {
      const { caseObj } = payload;
      $('consult-mode-pill').textContent = caseObj.modeLabel;
      $('consult-mode-pill').className =
        caseObj.mode === 'MODE_B'
          ? 'px-3 py-1 rounded-full text-xs sm:text-sm font-bold bg-teal-100 text-[#0F766E]'
          : 'px-3 py-1 rounded-full text-xs sm:text-sm font-bold bg-[#EBF4FA] text-[#0F4C81]';

      renderClinicalMarkdown($('consult-result-content'), caseObj.markdown);
      $('consult-result-content').classList.remove('hidden');
      $('consult-result-toolbar').classList.remove('hidden');
      $('consult-result-toolbar').classList.add('flex');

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
    const mode = detectConsultMode(patient);

    if (mode === 'NONE') {
      showToast('Vui lòng nhập triệu chứng lâm sàng hoặc kết quả cận lâm sàng!', 'warning');
      $('pt-symptoms').focus();
      return;
    }

    const btn = $('btn-submit-consult');
    btn.disabled = true;

    const modeLabel =
      mode === 'MODE_B'
        ? 'Chế độ B: Phễu Biện luận Ngược 3 Tầng'
        : 'Chế độ A: Biện luận Toàn diện';

    setConsultView('loading', {
      title:
        mode === 'MODE_B'
          ? 'Đang xây dựng Phễu Biện luận Ngược 3 Tầng...'
          : 'Đang biện luận chẩn đoán & lập phác đồ 3 trụ cột...'
    });

    // Smooth scroll to result on mobile
    if (window.innerWidth < 1024) {
      $('case-result-wrapper').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    const userPrompt = `THÔNG TIN CA BỆNH CẦN HỘI CHẨN:\n${buildPatientSummaryText(patient)}`;

    try {
      const markdown = await callGeminiAPI({
        systemPrompt: mode === 'MODE_B' ? PROMPT_MODE_B : PROMPT_MODE_A,
        userPrompt
      });

      const caseObj = {
        id: 'case_' + Date.now(),
        timestamp: formatDateTime(),
        mode,
        modeLabel,
        patient,
        markdown,
        isUpdated: false
      };

      state.currentCase = caseObj;
      setConsultView('result', { caseObj });
    } catch (err) {
      setConsultView('error', { message: err.message });
    } finally {
      btn.disabled = false;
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

    const btn = $('btn-update-diagnosis');
    btn.disabled = true;

    const updatedPatient = {
      ...state.currentCase.patient,
      symptoms: newSymptoms
    };

    // Sync newly gathered symptoms into the form for complete record
    $('pt-symptoms').value = newSymptoms;
    updateModeIndicator();

    setConsultView('loading', {
      title: 'Đang tổng hợp dữ liệu cũ + triệu chứng mới & chốt phác đồ...'
    });

    const userPrompt = `DỮ LIỆU BAN ĐẦU (CẬN LÂM SÀNG & CƠ ĐỊA):\n${buildPatientSummaryText(state.currentCase.patient)}\n\nTÓM TẮT PHỄU BIỆN LUẬN BƯỚC 1 ĐÃ GỢI Ý:\n${state.currentCase.markdown.slice(0, 2200)}\n\nTRIỆU CHỨNG LÂM SÀNG / XÉT NGHIỆM BỔ SUNG VỪA KHAI THÁC ĐƯỢC (BƯỚC 2):\n${newSymptoms}`;

    try {
      const markdown = await callGeminiAPI({
        systemPrompt: PROMPT_MODE_B_FOLLOWUP,
        userPrompt
      });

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
      setConsultView('result', { caseObj });
      showToast('Đã cập nhật và chốt lại chẩn đoán thành công!', 'success');
    } catch (err) {
      setConsultView('error', { message: err.message });
    } finally {
      btn.disabled = false;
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
    const history = loadHistory();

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

    if (view === 'empty') {
      $('lookup-empty-state').classList.remove('hidden');
    } else if (view === 'loading') {
      $('lookup-loading-title').textContent = payload.title || 'Đang tra cứu dữ liệu y khoa...';
      $('lookup-loading-state').classList.remove('hidden');
      $('lookup-loading-state').classList.add('flex');
    } else if (view === 'error') {
      $('lookup-error-msg').textContent = payload.message || 'Không thể tra cứu.';
      $('lookup-error-box').classList.remove('hidden');
    } else if (view === 'result') {
      const { type, query, filters, markdown } = payload;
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

      if (type === 'drug') {
        $('drug-mandatory-note').classList.remove('hidden');
      }
    }
  }

  async function handleDrugLookup(e) {
    e.preventDefault();
    const query = $('drug-query').value.trim();
    if (!query) return;

    const filters = { ...state.popFilters };
    const btn = $('btn-submit-drug');
    btn.disabled = true;

    setLookupView('loading', { title: `Đang tra cứu Dược thư cho "${query}"...` });
    if (window.innerWidth < 1024) {
      $('lookup-result-wrapper').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    const activeNames = [
      filters.elderly ? 'Người cao tuổi (>65t)' : '',
      filters.renal ? 'Suy thận' : '',
      filters.hepatic ? 'Suy gan' : ''
    ].filter(Boolean);

    const userPrompt = `Tra cứu chi tiết thuốc chuẩn dược thư cho: "${query}".${
      activeNames.length
        ? `\nĐẶC BIỆT LƯU Ý HIỆU CHỈNH LIỀU & CẢNH BÁO CHO NHÓM: ${activeNames.join(', ')}.`
        : ''
    }`;

    try {
      const markdown = await callGeminiAPI({
        systemPrompt: buildDrugSystemPrompt(filters),
        userPrompt
      });
      state.currentLookup = { type: 'drug', query, filters, markdown };
      setLookupView('result', state.currentLookup);
    } catch (err) {
      setLookupView('error', { message: err.message });
    } finally {
      btn.disabled = false;
    }
  }

  async function handleDiseaseLookup(e) {
    e.preventDefault();
    const query = $('disease-query').value.trim();
    if (!query) return;

    const btn = $('btn-submit-disease');
    btn.disabled = true;

    setLookupView('loading', { title: `Đang tra cứu phác đồ chuẩn cho "${query}"...` });
    if (window.innerWidth < 1024) {
      $('lookup-result-wrapper').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    try {
      const markdown = await callGeminiAPI({
        systemPrompt: PROMPT_DISEASE,
        userPrompt: `Tóm tắt tiêu chuẩn chẩn đoán và phác đồ điều trị cập nhật cho bệnh lý: "${query}".`
      });
      state.currentLookup = { type: 'disease', query, filters: null, markdown };
      setLookupView('result', state.currentLookup);
    } catch (err) {
      setLookupView('error', { message: err.message });
    } finally {
      btn.disabled = false;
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
      if (!key) {
        showSettingsStatus('Vui lòng dán chuỗi Gemini API Key vào ô phía trên trước khi lưu.', true);
        return;
      }
      $('input-api-key').value = key;
      localStorage.setItem(STORAGE.API_KEY, key);
      localStorage.setItem(STORAGE.MODEL, selectedModel);
      localStorage.removeItem(STORAGE.RESOLVED_MODEL);
      updateApiStatusIndicator();

      const btn = $('btn-save-settings');
      btn.disabled = true;
      btn.textContent = 'Đang đồng bộ Model...';

      if (navigator.onLine) {
        try {
          const models = await fetchAvailableGeminiModels(key);
          populateModelDropdown(models, selectedModel);
          if (selectedModel === 'auto' && models[0]) {
            localStorage.setItem(STORAGE.RESOLVED_MODEL, models[0].id);
          }
          updateApiStatusIndicator();
          const activeName = selectedModel === 'auto' ? (models[0]?.id || 'Tự động') : selectedModel;
          showSettingsStatus(
            `✅ Đã lưu cấu hình thành công! Tìm thấy ${models.length} mô hình Gemini khả dụng (ưu tiên dùng: ${activeName}).`,
            false
          );
          showToast(`Đã lưu API Key & tự động nhận diện ${models.length} mô hình Gemini!`, 'success');
          setTimeout(closeSettingsModal, 900);
        } catch (err) {
          showSettingsStatus(`⚠️ Đã lưu Key nhưng chưa quét được danh sách Model: ${err.message}`, true);
        } finally {
          btn.disabled = false;
          btn.textContent = 'Lưu cấu hình';
        }
      } else {
        btn.disabled = false;
        btn.textContent = 'Lưu cấu hình';
        showSettingsStatus('Đã lưu API Key (đang ngoại tuyến, sẽ tự chọn mô hình khi có mạng).', false);
        setTimeout(closeSettingsModal, 750);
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
      if (!key) {
        showSettingsStatus('Vui lòng nhập API Key để kiểm tra kết nối.', true);
        return;
      }
      $('input-api-key').value = key;
      const btn = $('btn-test-api');
      btn.disabled = true;
      btn.textContent = 'Đang kiểm tra...';
      showSettingsStatus('Đang quét mô hình tương thích và gửi tín hiệu kiểm tra tới Google Gemini...', false);
      try {
        await callGeminiAPI({
          systemPrompt: 'Trả lời ngắn gọn 1 câu xác nhận kết nối thành công bằng tiếng Việt.',
          userPrompt: 'Ping',
          overrideKey: key,
          overrideModel: model
        });
        const resolved = localStorage.getItem(STORAGE.RESOLVED_MODEL) || model;
        showSettingsStatus(`✅ Kết nối thành công với mô hình "${resolved}"! Bạn có thể nhấn "Lưu cấu hình".`, false);
      } catch (err) {
        showSettingsStatus(`❌ ${err.message}`, true);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Kiểm tra kết nối';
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
      updateModeIndicator();
      state.currentCase = null;
      setConsultView('empty');
      showToast('Đã xóa trắng biểu mẫu ca bệnh.', 'info');
    });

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
