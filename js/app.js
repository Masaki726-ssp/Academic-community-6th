/* =====================================================================
   js/app.js — Router, State Management, Custom Modal, Toast และ Dashboard
   ===================================================================== */

window.SA6UI = (() => {
  function toast(message, type = 'info', duration = 3200) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(20px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, duration);
  }

  function openModal({ title, body, buttons = [], size = '' }) {
    const overlay = document.getElementById('modalOverlay');
    const box = document.getElementById('modalBox');
    const titleEl = document.getElementById('modalTitle');
    const bodyEl = document.getElementById('modalBody');
    const footerEl = document.getElementById('modalFooter');
    if (!overlay || !box) return;

    box.className = `modal-box ${size}`.trim();
    titleEl.textContent = title || '';
    bodyEl.innerHTML = body || '';
    footerEl.innerHTML = '';

    buttons.forEach((btn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn ${btn.className || 'btn-ghost'}`;
      b.textContent = btn.label;
      b.onclick = () => btn.onClick && btn.onClick();
      footerEl.appendChild(b);
    });

    overlay.classList.add('open');
  }

  function closeModal() {
    const overlay = document.getElementById('modalOverlay');
    if (overlay) overlay.classList.remove('open');
  }

  function confirmModal({ title, message, confirmText = 'ยืนยัน', confirmClass = 'btn-primary', onConfirm }) {
    openModal({
      title: title || 'ยืนยันการทำรายการ',
      body: `<p style="margin:0; font-size:0.96rem;">${message}</p>`,
      buttons: [
        { label: 'ยกเลิก', className: 'btn-ghost', onClick: closeModal },
        {
          label: confirmText,
          className: confirmClass,
          onClick: () => {
            closeModal();
            if (onConfirm) onConfirm();
          }
        }
      ]
    });
  }

  return { toast, openModal, closeModal, confirmModal };
})();

window.SA6App = (() => {
  let currentPage = 'dashboard';
  let dashChart = null;

  const PAGE_TITLES = {
    dashboard: 'แดชบอร์ดภาพรวม',
    exams: 'จัดการชุดข้อสอบและเฉลย',
    designer: 'ออกแบบกระดาษคำตอบ OMR',
    scanner: 'สแกนตรวจกระดาษคำตอบ',
    students: 'ทะเบียนรายชื่อผู้เข้าสอบ',
    reports: 'รายงานและวิเคราะห์ข้อสอบ'
  };

  function toggleSidebar(forceOpen) {
    const sb = document.getElementById('sidebar');
    const bd = document.getElementById('sidebarBackdrop');
    if (!sb || !bd) return;
    const willOpen = forceOpen !== undefined ? forceOpen : !sb.classList.contains('open');
    sb.classList.toggle('open', willOpen);
    bd.classList.toggle('open', willOpen);
  }

  function navigate(page) {
    if (!window.SA6Auth.isAuthenticated()) {
      showLoginScreen();
      return;
    }

    if (currentPage === 'scanner' && page !== 'scanner' && window.SA6Scanner) {
      window.SA6Scanner.stopCamera();
    }

    currentPage = PAGE_TITLES[page] ? page : 'dashboard';
    document.querySelectorAll('.page-section').forEach((sec) => sec.classList.remove('active'));
    const target = document.getElementById(`page-${currentPage}`);
    if (target) target.classList.add('active');

    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === currentPage);
    });

    const titleEl = document.getElementById('topbarTitle');
    if (titleEl) titleEl.textContent = PAGE_TITLES[currentPage];

    toggleSidebar(false);
    renderCurrentPage();
  }

  function renderCurrentPage() {
    if (currentPage === 'dashboard') renderDashboard();
    else if (currentPage === 'exams') window.SA6Exams.render();
    else if (currentPage === 'designer') window.SA6Designer.render();
    else if (currentPage === 'scanner') window.SA6Scanner.render();
    else if (currentPage === 'students') window.SA6Students.render();
    else if (currentPage === 'reports') window.SA6Reports.render();
  }

  function refreshSelectors() {
    renderCurrentPage();
  }

  function renderDashboard() {
    const exams = window.SA6DB.list('exams');
    const results = window.SA6DB.list('results');
    const students = window.SA6DB.list('students');
    const dbStatus = window.SA6DB.getStatus();

    const pctList = results.map((r) => Number(r.percentage) || 0);
    const avgPct = pctList.length ? (pctList.reduce((a, b) => a + b, 0) / pctList.length).toFixed(1) : '0.0';
    const maxScore = results.length ? Math.max(...results.map((r) => Number(r.score) || 0)) : 0;
    const minScore = results.length ? Math.min(...results.map((r) => Number(r.score) || 0)) : 0;

    document.getElementById('kpiExams').textContent = exams.length;
    document.getElementById('kpiScanned').textContent = results.length;
    document.getElementById('kpiAvg').textContent = `${avgPct}%`;
    document.getElementById('kpiMaxMin').textContent = results.length ? `${maxScore} / ${minScore}` : '-';
    document.getElementById('kpiStudentsSub').textContent = `ในทะเบียน ${students.length} คน`;
    document.getElementById('kpiSyncMode').textContent =
      dbStatus.mode === 'cloud'
        ? (dbStatus.status === 'online' ? 'Cloud Real-time' : 'Offline Queue')
        : 'Local Demo';

    // ตารางรายการสแกนล่าสุด
    const recentBody = document.getElementById('dashRecentBody');
    if (recentBody) {
      const sorted = [...results].sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)).slice(0, 8);
      recentBody.innerHTML = sorted.length
        ? sorted
            .map(
              (r) => `
            <tr>
              <td><strong>${escapeHtml(r.studentId)}</strong></td>
              <td>${escapeHtml(r.studentName)}</td>
              <td class="text-center"><span class="badge badge-gold">${escapeHtml(r.examSet)}</span></td>
              <td class="text-right"><strong>${r.score}/${r.maxScore}</strong></td>
              <td class="text-right">${r.percentage}%</td>
              <td class="text-center text-muted" style="font-size:0.82rem;">${new Date(r.updatedAt || r.createdAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}</td>
            </tr>`
            )
            .join('')
        : `<tr><td colspan="6" class="text-center text-muted" style="padding:20px;">ยังไม่มีรายการสแกน</td></tr>`;
    }

    // กราฟแท่งการกระจายช่วงคะแนน
    const cv = document.getElementById('dashScoreChart');
    if (cv && window.Chart) {
      if (dashChart) dashChart.destroy();
      const bins = [0, 0, 0, 0, 0];
      results.forEach((r) => {
        const p = Number(r.percentage) || 0;
        if (p <= 20) bins[0]++;
        else if (p <= 40) bins[1]++;
        else if (p <= 60) bins[2]++;
        else if (p <= 80) bins[3]++;
        else bins[4]++;
      });
      dashChart = new window.Chart(cv, {
        type: 'bar',
        data: {
          labels: ['0–20%', '21–40%', '41–60%', '61–80%', '81–100%'],
          datasets: [{
            label: 'จำนวนกระดาษ (แผ่น)',
            data: bins,
            backgroundColor: ['#DC2626', '#F59E0B', '#FACC15', '#990020', '#7B0018'],
            borderRadius: 7
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
        }
      });
    }
  }

  function updateSyncBadge({ status, mode, queueCount, detail }) {
    const pill = document.getElementById('syncStatusPill');
    const txt = document.getElementById('syncStatusText');
    if (!pill || !txt) return;

    pill.className = `sync-pill ${status}`;
    if (status === 'online') txt.textContent = 'ออนไลน์/ซิงก์แล้ว';
    else if (status === 'syncing') txt.textContent = 'กำลังซิงก์...';
    else if (status === 'offline') txt.textContent = queueCount ? `ออฟไลน์ (ค้าง ${queueCount})` : 'ออฟไลน์';
    else txt.textContent = 'โหมด Local Demo';
    pill.title = detail || (mode === 'cloud' ? 'เชื่อมต่อ Firebase Firestore' : 'คลิกเพื่อดูวิธีเชื่อมต่อ Cloud Sync');
  }

  function showSyncInfoModal() {
    const st = window.SA6DB.getStatus();
    window.SA6UI.openModal({
      title: 'สถานะการเชื่อมต่อฐานข้อมูลออนไลน์',
      body: `
        <div class="alert ${st.mode === 'cloud' ? 'alert-success' : 'alert-warn'}">
          <div>
            <strong>${st.mode === 'cloud' ? 'เชื่อมต่อ Firebase Firestore แล้ว' : 'กำลังทำงานในโหมด Local Demo'}</strong><br>
            ${
              st.mode === 'cloud'
                ? 'ข้อมูลทั้งหมดซิงก์ข้ามทุกอุปกรณ์แบบ Real-time ทันที หากอินเทอร์เน็ตหลุดระบบจะเก็บคิวออฟไลน์ให้อัตโนมัติ'
                : 'ขณะนี้ข้อมูลถูกเก็บในเบราว์เซอร์เครื่องนี้ (localStorage) หากต้องการให้ทุกเครื่องซิงก์ตรงกัน ให้นำค่า Firebase Config ไปวางในไฟล์ <code>js/config.js</code>'
            }
          </div>
        </div>
        <div style="font-size:0.88rem; color:var(--text-secondary);">
          <p style="margin:6px 0;"><strong>รหัสอุปกรณ์นี้:</strong> <code>${window.SA6DB.getDeviceId()}</code></p>
          <p style="margin:6px 0;"><strong>รายการรออัปโหลด (Offline Queue):</strong> ${st.queueCount} รายการ</p>
        </div>
      `,
      buttons: [
        ...(st.mode === 'cloud' && st.queueCount > 0
          ? [{ label: 'ลองซิงก์ตอนนี้', className: 'btn-gold', onClick: () => { window.SA6DB.flushOfflineQueue(); window.SA6UI.closeModal(); } }]
          : []),
        ...(st.mode === 'local'
          ? [{ label: 'รีเซ็ตข้อมูลตัวอย่าง', className: 'btn-outline', onClick: () => { window.SA6DB.resetDemoData(); window.SA6UI.closeModal(); window.SA6UI.toast('รีเซ็ตข้อมูลตัวอย่างแล้ว', 'info'); renderCurrentPage(); } }]
          : []),
        { label: 'ปิด', className: 'btn-primary', onClick: () => window.SA6UI.closeModal() }
      ]
    });
  }

  function showLoginScreen() {
    document.getElementById('loginScreen').classList.remove('hidden');
    document.getElementById('appShell').classList.add('hidden');
  }

  function showAppShell() {
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    const session = window.SA6Auth.getSession();
    const userLabel = document.getElementById('sidebarUserLabel');
    if (userLabel && session) userLabel.textContent = session.username;
    navigate(currentPage || 'dashboard');
  }

  function bindLoginForm() {
    const form = document.getElementById('loginForm');
    const userIn = document.getElementById('loginUsername');
    const passIn = document.getElementById('loginPassword');
    const remIn = document.getElementById('loginRemember');
    const errBox = document.getElementById('loginError');
    const toggleBtn = document.getElementById('togglePasswordBtn');

    if (toggleBtn && passIn) {
      toggleBtn.addEventListener('click', () => {
        const isPwd = passIn.type === 'password';
        passIn.type = isPwd ? 'text' : 'password';
        toggleBtn.setAttribute('aria-label', isPwd ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน');
        toggleBtn.innerHTML = isPwd
          ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
          : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
      });
    }

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errBox.classList.add('hidden');
        const res = await window.SA6Auth.login(userIn.value, passIn.value, remIn.checked);
        if (!res.ok) {
          errBox.textContent = res.message;
          errBox.classList.remove('hidden');
          return;
        }
        window.SA6UI.toast('เข้าสู่ระบบสำเร็จ ยินดีต้อนรับสู่ SA6 OMR', 'success');
        passIn.value = '';
        showAppShell();
      });
    }
  }

  function logout() {
    window.SA6UI.confirmModal({
      title: 'ออกจากระบบ',
      message: 'ต้องการออกจากระบบ SA6 OMR ใช่หรือไม่?',
      confirmText: 'ออกจากระบบ',
      confirmClass: 'btn-danger',
      onConfirm: () => {
        if (window.SA6Scanner) window.SA6Scanner.stopCamera();
        window.SA6Auth.logout();
        showLoginScreen();
        window.SA6UI.toast('ออกจากระบบแล้ว', 'info');
      }
    });
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  async function boot() {
    bindLoginForm();
    window.SA6DB.onStatusChange(updateSyncBadge);
    window.SA6DB.onChange(() => {
      if (window.SA6Auth.isAuthenticated() && currentPage !== 'designer' && currentPage !== 'scanner') {
        renderCurrentPage();
      } else if (window.SA6Auth.isAuthenticated() && currentPage === 'dashboard') {
        renderDashboard();
      }
    });

    await window.SA6DB.init();

    // ลงทะเบียน Service Worker สำหรับ PWA
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    if (window.SA6Auth.isAuthenticated()) {
      showAppShell();
    } else {
      showLoginScreen();
    }

    setTimeout(() => {
      const loader = document.getElementById('loadingScreen');
      if (loader) loader.classList.add('fade-out');
    }, 380);
  }

  document.addEventListener('DOMContentLoaded', boot);

  return {
    navigate,
    toggleSidebar,
    refreshSelectors,
    showSyncInfoModal,
    logout
  };
})();
