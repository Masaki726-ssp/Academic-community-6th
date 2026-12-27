/* =====================================================================
   js/scanner.js — ระบบสแกนกระดาษคำตอบสด (Live Camera) + Batch Upload + Auto-Capture
   เสียง Beep (Web Audio API), สั่นมือถือ, Duplicate Protection และ Manual Review
   ===================================================================== */

window.SA6Scanner = (() => {
  let mediaStream = null;
  let videoTrack = null;
  let currentFacing = 'environment';
  let torchEnabled = false;
  let autoCaptureOn = true;
  let loopTimer = null;
  let stableFrames = 0;
  let isProcessing = false;
  let scanMode = 'student'; // 'student' | 'answerKey'
  let keyTarget = { examId: null, setLabel: 'A' };
  let lastResult = null;

  // เสียง Beep ด้วย Web Audio API (ไม่ต้องพึ่งไฟล์เสียงภายนอก)
  function playBeep(freq = 880, duration = 0.14) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.value = 0.18;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.stop(ctx.currentTime + duration);
    } catch (e) {
      // เงียบถ้าอุปกรณ์ปิดเสียง
    }
    if (navigator.vibrate) {
      try { navigator.vibrate(100); } catch (e) {}
    }
  }

  function enterAnswerKeyMode(examId, setLabel) {
    scanMode = 'answerKey';
    keyTarget = { examId, setLabel };
  }

  function exitAnswerKeyMode() {
    scanMode = 'student';
    render();
  }

  function getSelectedExamAndTemplate() {
    const examSel = document.getElementById('scanExamSelect');
    const tplSel = document.getElementById('scanTemplateSelect');
    const exams = window.SA6DB.list('exams');
    const tpls = window.SA6DB.list('templates');
    const exam = examSel ? exams.find((e) => e.id === examSel.value) : exams[0];
    let tpl = tplSel ? tpls.find((t) => t.id === tplSel.value) : null;
    if (!tpl && exam?.templateId) tpl = tpls.find((t) => t.id === exam.templateId);
    if (!tpl) tpl = tpls[0];
    return { exam, tpl };
  }

  function render() {
    const container = document.getElementById('scannerPageContainer');
    if (!container) return;

    const exams = window.SA6DB.list('exams');
    const tpls = window.SA6DB.list('templates');
    const cvReady = window.SA6OMREngine.isOpenCVReady();

    const modeBanner =
      scanMode === 'answerKey'
        ? `<div class="alert alert-warn" style="justify-content:space-between; align-items:center;">
             <div><strong>โหมดสแกนเฉลยจากกระดาษจริง:</strong> ระบบจะนำคำตอบที่อ่านได้ไปบันทึกเป็นเฉลยชุด <strong>${keyTarget.setLabel}</strong></div>
             <button class="btn btn-sm btn-ghost" onclick="SA6Scanner.exitAnswerKeyMode()">กลับโหมดตรวจนักเรียน</button>
           </div>`
        : '';

    container.innerHTML = `
      ${modeBanner}
      <div class="card" style="padding:14px 16px;">
        <div class="form-row-3">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">ชุดข้อสอบที่ใช้ตรวจ</label>
            <select class="form-control" id="scanExamSelect">
              ${exams.map((e) => `<option value="${e.id}" ${scanMode === 'answerKey' && keyTarget.examId === e.id ? 'selected' : ''}>${escapeHtml(e.title)} (${e.questionCount} ข้อ)</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">แม่แบบกระดาษคำตอบ</label>
            <select class="form-control" id="scanTemplateSelect">
              ${tpls.map((t) => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">สถานะเอนจิน OMR</label>
            <div style="display:flex; align-items:center; gap:8px; height:39px;">
              <span class="badge ${cvReady ? 'badge-green' : 'badge-warn'}">${cvReady ? 'OpenCV.js พร้อมใช้งาน' : 'โหมด Canvas (กำลังโหลด OpenCV)'}</span>
              <span class="badge badge-gold">QR Auto</span>
            </div>
          </div>
        </div>
      </div>

      <div class="scanner-layout">
        <!-- กล้องสด & นำเข้าภาพ -->
        <div class="card" style="padding:14px;">
          <div class="camera-stage" id="cameraStage">
            <video id="scannerVideo" playsinline autoplay muted></video>
            <canvas id="scannerOverlayCanvas"></canvas>
            <div class="camera-guide" id="cameraGuide"></div>
            <div class="camera-status-bar">
              <span id="cameraStatusText">กดปุ่ม "เปิดกล้องสด" หรืออัปโหลดภาพกระดาษคำตอบ</span>
              <span id="cameraCornerBadge" class="badge badge-warn">รอ 4 มุม</span>
            </div>
          </div>

          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:12px;">
            <button class="btn btn-primary" id="btnToggleCamera" onclick="SA6Scanner.toggleCamera()">เปิดกล้องสด</button>
            <button class="btn btn-gold" id="btnSnapNow" onclick="SA6Scanner.captureAndProcess()" disabled>ถ่ายและตรวจทันที</button>
            <button class="btn btn-ghost btn-sm" onclick="SA6Scanner.switchCamera()">สลับกล้อง</button>
            <button class="btn btn-ghost btn-sm" id="btnTorch" onclick="SA6Scanner.toggleTorch()">แฟลช</button>
            <label class="form-check" style="margin-left:auto;">
              <input type="checkbox" id="chkAutoCapture" ${autoCaptureOn ? 'checked' : ''} onchange="SA6Scanner.setAutoCapture(this.checked)">
              Auto-Capture
            </label>
          </div>

          <div class="grid grid-2" style="margin-top:12px; gap:10px;">
            <label class="dropzone" id="batchDropzone" style="margin:0;">
              <strong style="color:var(--red-primary); font-family:var(--font-heading);">อัปโหลดภาพ / Batch Upload</strong>
              <div class="form-hint">ลากวางหรือเลือกได้หลายไฟล์พร้อมกัน (JPG/PNG)</div>
              <input type="file" accept="image/*" multiple class="hidden" onchange="SA6Scanner.handleBatchUpload(event)">
            </label>
            <label class="dropzone" style="margin:0; background:#FFFDF2; border-color:#FACC15;">
              <strong style="color:#92400E; font-family:var(--font-heading);">ถ่ายภาพด่วน (มือถือ)</strong>
              <div class="form-hint">เปิดแอปกล้องเครื่องโดยตรงสำหรับมือถือ</div>
              <input type="file" accept="image/*" capture="environment" class="hidden" onchange="SA6Scanner.handleBatchUpload(event)">
            </label>
          </div>
          <div id="batchProgressWrap" class="hidden" style="margin-top:10px;"></div>
        </div>

        <!-- การ์ดผลลัพธ์ล่าสุด -->
        <div class="card" id="scanResultCard">
          <div class="card-header">
            <h3 class="card-title">ผลการสแกนล่าสุด</h3>
            <span class="badge badge-info">Real-time Feedback</span>
          </div>
          <div id="scanResultBody">
            <div class="empty-state" style="padding:28px 10px;">
              <h4>พร้อมตรวจกระดาษคำตอบ</h4>
              <p>เมื่อจับครบ 4 มุมและนิ่ง ~0.5 วินาที ระบบจะถ่ายและตรวจให้อัตโนมัติ พร้อมเสียง Beep และ Overlay สีเขียว/แดง/เหลือง</p>
            </div>
          </div>
        </div>
      </div>`;

    setupDragAndDrop();
    if (lastResult) renderLastResult(lastResult);
  }

  function setupDragAndDrop() {
    const dz = document.getElementById('batchDropzone');
    if (!dz) return;
    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.classList.add('dragover');
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      if (e.dataTransfer?.files?.length) {
        processFileList(e.dataTransfer.files);
      }
    });
  }

  function setAutoCapture(val) {
    autoCaptureOn = Boolean(val);
    stableFrames = 0;
  }

  async function toggleCamera() {
    if (mediaStream) {
      stopCamera();
      return;
    }
    await startCamera();
  }

  async function startCamera() {
    const video = document.getElementById('scannerVideo');
    const statusText = document.getElementById('cameraStatusText');
    const btnToggle = document.getElementById('btnToggleCamera');
    const btnSnap = document.getElementById('btnSnapNow');
    if (!video) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      window.SA6UI.toast('เบราว์เซอร์นี้ไม่รองรับกล้องสด กรุณาใช้ปุ่ม "ถ่ายภาพด่วน (มือถือ)" แทน', 'warning');
      return;
    }

    try {
      stopCamera();
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: currentFacing },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });
      video.srcObject = mediaStream;
      videoTrack = mediaStream.getVideoTracks()[0] || null;
      await video.play();

      if (btnToggle) {
        btnToggle.textContent = 'ปิดกล้อง';
        btnToggle.classList.replace('btn-primary', 'btn-danger');
      }
      if (btnSnap) btnSnap.disabled = false;
      if (statusText) statusText.textContent = 'เล็งกรอบสีเหลืองให้ครอบจุดสีดำทั้ง 4 มุม';

      startProbeLoop();
    } catch (err) {
      console.warn('เปิดกล้องไม่ได้:', err);
      window.SA6UI.toast('ไม่สามารถเปิดกล้องได้ กรุณาอนุญาตสิทธิ์กล้อง หรือใช้ปุ่มถ่ายภาพด่วน', 'error');
    }
  }

  function stopCamera() {
    if (loopTimer) {
      clearInterval(loopTimer);
      loopTimer = null;
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
      videoTrack = null;
    }
    const video = document.getElementById('scannerVideo');
    if (video) video.srcObject = null;
    const btnToggle = document.getElementById('btnToggleCamera');
    if (btnToggle) {
      btnToggle.textContent = 'เปิดกล้องสด';
      btnToggle.classList.replace('btn-danger', 'btn-primary');
    }
    const btnSnap = document.getElementById('btnSnapNow');
    if (btnSnap) btnSnap.disabled = true;
    const guide = document.getElementById('cameraGuide');
    if (guide) guide.classList.remove('locked');
    stableFrames = 0;
  }

  async function switchCamera() {
    currentFacing = currentFacing === 'environment' ? 'user' : 'environment';
    if (mediaStream) await startCamera();
  }

  async function toggleTorch() {
    if (!videoTrack || !videoTrack.getCapabilities) {
      window.SA6UI.toast('อุปกรณ์นี้ไม่รองรับการเปิดแฟลชผ่านเว็บ', 'warning');
      return;
    }
    const caps = videoTrack.getCapabilities();
    if (!caps.torch) {
      window.SA6UI.toast('กล้องนี้ไม่รองรับไฟแฟลช (Torch)', 'warning');
      return;
    }
    torchEnabled = !torchEnabled;
    try {
      await videoTrack.applyConstraints({ advanced: [{ torch: torchEnabled }] });
      window.SA6UI.toast(torchEnabled ? 'เปิดไฟแฟลชแล้ว' : 'ปิดไฟแฟลชแล้ว', 'info');
    } catch (e) {
      torchEnabled = false;
      window.SA6UI.toast('ไม่สามารถสั่งเปิดแฟลชได้', 'warning');
    }
  }

  function startProbeLoop() {
    if (loopTimer) clearInterval(loopTimer);
    const needFrames = window.SA6_CONFIG.omr.autoCaptureStableFrames || 5;

    loopTimer = setInterval(() => {
      if (!mediaStream || isProcessing) return;
      const video = document.getElementById('scannerVideo');
      const guide = document.getElementById('cameraGuide');
      const badge = document.getElementById('cameraCornerBadge');
      if (!video || !video.videoWidth) return;

      const corners = window.SA6OMREngine.probeCornersFromVideo(video);
      if (corners && corners.length === 4) {
        stableFrames++;
        if (guide) guide.classList.add('locked');
        if (badge) {
          badge.className = 'badge badge-green';
          badge.textContent = autoCaptureOn ? `จับครบ 4 มุม (${Math.min(stableFrames, needFrames)}/${needFrames})` : 'จับครบ 4 มุม';
        }
        if (autoCaptureOn && stableFrames >= needFrames) {
          stableFrames = 0;
          captureAndProcess();
        }
      } else {
        stableFrames = 0;
        if (guide) guide.classList.remove('locked');
        if (badge) {
          badge.className = 'badge badge-warn';
          badge.textContent = 'รอ 4 มุม';
        }
      }
    }, 120);
  }

  async function captureAndProcess() {
    const video = document.getElementById('scannerVideo');
    if (!video || !video.videoWidth || isProcessing) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    await processCanvasImage(canvas, 'Live Camera');
  }

  async function handleBatchUpload(event) {
    const files = event.target.files;
    if (!files || !files.length) return;
    await processFileList(files);
    event.target.value = '';
  }

  async function processFileList(files) {
    const wrap = document.getElementById('batchProgressWrap');
    const total = files.length;
    if (wrap && total > 1) {
      wrap.classList.remove('hidden');
      wrap.innerHTML = `<div class="alert alert-info">กำลังประมวลผล 0/${total} แผ่น...</div>`;
    }

    for (let i = 0; i < total; i++) {
      const file = files[i];
      if (!file.type.startsWith('image/')) continue;
      if (wrap && total > 1) {
        wrap.innerHTML = `<div class="alert alert-info">กำลังประมวลผลแผ่นที่ ${i + 1}/${total}: ${escapeHtml(file.name)}</div>`;
      }
      const canvas = await loadFileToCanvas(file);
      await processCanvasImage(canvas, file.name, total > 1);
    }

    if (wrap && total > 1) {
      wrap.innerHTML = `<div class="alert alert-success">ประมวลผลครบ ${total} ไฟล์เรียบร้อยแล้ว</div>`;
    }
  }

  function loadFileToCanvas(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const maxSide = 1600;
        let w = img.naturalWidth;
        let h = img.naturalHeight;
        if (Math.max(w, h) > maxSide) {
          const scale = maxSide / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(c);
      };
      img.onerror = (e) => {
        URL.revokeObjectURL(url);
        reject(e);
      };
      img.src = url;
    });
  }

  async function processCanvasImage(canvas, sourceLabel = 'Image', silentBatch = false) {
    const { exam, tpl } = getSelectedExamAndTemplate();
    if (!exam || !tpl) {
      window.SA6UI.toast('กรุณาสร้างชุดข้อสอบและแม่แบบกระดาษคำตอบก่อนสแกน', 'warning');
      return;
    }

    isProcessing = true;
    try {
      const omrOut = await window.SA6OMREngine.processSheet(canvas, tpl, exam);

      // ตรวจสอบโหมดสแกนเฉลยจากกระดาษจริง
      if (scanMode === 'answerKey') {
        const targetExam = window.SA6DB.getById('exams', keyTarget.examId) || exam;
        const nextKeys = targetExam.answerKeys[keyTarget.setLabel] || [];
        omrOut.rawAnswers.forEach((ans, idx) => {
          if (nextKeys[idx]) {
            nextKeys[idx].keys = ans.selected.slice(0, 1);
            nextKeys[idx].type = 'normal';
          }
        });
        targetExam.answerKeys[keyTarget.setLabel] = nextKeys;
        await window.SA6DB.upsert('exams', targetExam);
        playBeep(1040, 0.2);
        window.SA6UI.toast(`บันทึกเฉลยชุด ${keyTarget.setLabel} จากการสแกนสำเร็จ!`, 'success');
        scanMode = 'student';
        render();
        return;
      }

      // ตรวจสอบหาก QR Code ระบุชุดข้อสอบที่ต่างออกไป
      let matchedExam = exam;
      if (omrOut.qrData?.e) {
        const qrExam = window.SA6DB.getById('exams', omrOut.qrData.e);
        if (qrExam) matchedExam = qrExam;
      }

      const students = window.SA6DB.list('students');
      const cleanId = omrOut.studentId.replace(/\?/g, '').trim();
      const stu = students.find((s) => s.studentId === cleanId || s.studentId === omrOut.studentId);

      const newRecord = {
        examId: matchedExam.id,
        studentId: omrOut.studentId || 'UNKNOWN',
        studentName: stu ? stu.fullName : 'ไม่พบรหัสในทะเบียน',
        school: stu ? stu.school : '-',
        room: stu ? stu.room : '-',
        examSet: omrOut.examSet,
        answers: omrOut.graded.answers,
        correctCount: omrOut.graded.correctCount,
        wrongCount: omrOut.graded.wrongCount,
        blankCount: omrOut.graded.blankCount,
        multiCount: omrOut.graded.multiCount,
        score: omrOut.graded.score,
        maxScore: omrOut.graded.maxScore,
        percentage: omrOut.graded.percentage,
        lowConfidenceItems: omrOut.graded.lowConfidenceItems,
        thumbnailDataUrl: omrOut.overlayDataUrl,
        scannedByDevice: window.SA6DB.getDeviceId(),
        editedManually: false
      };

      // ป้องกันการสแกนซ้ำในวิชาเดียวกัน
      const existingResults = window.SA6DB.list('results').filter(
        (r) => r.examId === matchedExam.id && r.studentId === newRecord.studentId && !newRecord.studentId.includes('?')
      );

      if (existingResults.length > 0 && !silentBatch) {
        playBeep(440, 0.18);
        const oldRes = existingResults[0];
        showDuplicateModal(oldRes, newRecord);
      } else {
        const saved = await window.SA6DB.upsert('results', newRecord);
        lastResult = saved;
        playBeep(920, 0.14);
        renderLastResult(saved);
        if (!silentBatch) {
          window.SA6UI.toast(`ตรวจสำเร็จ: ${saved.studentId} (${saved.score}/${saved.maxScore})`, 'success');
        }
      }
    } catch (err) {
      console.error('OMR Error:', err);
      playBeep(260, 0.25);
      window.SA6UI.toast('เกิดข้อผิดพลาดในการอ่านภาพ: ' + err.message, 'error');
    } finally {
      setTimeout(() => {
        isProcessing = false;
      }, 650);
    }
  }

  function showDuplicateModal(oldRes, newRes) {
    window.SA6UI.openModal({
      title: 'ตรวจพบการสแกนซ้ำในวิชาเดียวกัน',
      body: `
        <div class="alert alert-warn">
          <div>รหัสประจำตัวสอบ <strong>${escapeHtml(newRes.studentId)}</strong> (${escapeHtml(newRes.studentName)}) เคยถูกตรวจไปแล้ว</div>
        </div>
        <div class="grid grid-2" style="gap:10px;">
          <div class="card" style="margin:0; text-align:center;">
            <div class="kpi-label">คะแนนเดิม</div>
            <div class="kpi-value">${oldRes.score}/${oldRes.maxScore}</div>
            <div class="kpi-sub">${oldRes.percentage}%</div>
          </div>
          <div class="card" style="margin:0; text-align:center; background:#FFFDF2; border-color:#FACC15;">
            <div class="kpi-label">คะแนนที่สแกนใหม่</div>
            <div class="kpi-value">${newRes.score}/${newRes.maxScore}</div>
            <div class="kpi-sub">${newRes.percentage}%</div>
          </div>
        </div>
      `,
      buttons: [
        { label: 'ยกเลิก', className: 'btn-ghost', onClick: () => window.SA6UI.closeModal() },
        {
          label: 'เก็บคะแนนที่สูงกว่า',
          className: 'btn-gold',
          onClick: async () => {
            if (newRes.score >= oldRes.score) {
              const saved = await window.SA6DB.upsert('results', { ...newRes, id: oldRes.id });
              lastResult = saved;
              renderLastResult(saved);
              window.SA6UI.toast('อัปเดตเป็นคะแนนที่สูงกว่าแล้ว', 'success');
            } else {
              lastResult = oldRes;
              renderLastResult(oldRes);
              window.SA6UI.toast('คงคะแนนเดิมที่สูงกว่าไว้', 'info');
            }
            window.SA6UI.closeModal();
          }
        },
        {
          label: 'บันทึกทับ',
          className: 'btn-primary',
          onClick: async () => {
            const saved = await window.SA6DB.upsert('results', { ...newRes, id: oldRes.id });
            lastResult = saved;
            renderLastResult(saved);
            window.SA6UI.closeModal();
            window.SA6UI.toast('บันทึกทับผลการสแกนเรียบร้อย', 'success');
          }
        }
      ]
    });
  }

  function renderLastResult(res) {
    const body = document.getElementById('scanResultBody');
    if (!body || !res) return;

    const warnHtml =
      (res.lowConfidenceItems && res.lowConfidenceItems.length) || res.studentId.includes('?')
        ? `<div class="alert alert-warn" style="font-size:0.83rem; padding:8px 10px;">
             <div>ควรตรวจสอบด้วยมือ: ${res.studentId.includes('?') ? 'รหัสประจำตัวสอบไม่ชัดเจน ' : ''}${res.lowConfidenceItems?.length ? `ข้อ ${res.lowConfidenceItems.join(', ')}` : ''}</div>
           </div>`
        : '';

    body.innerHTML = `
      ${res.thumbnailDataUrl ? `<img src="${res.thumbnailDataUrl}" class="result-preview-img" alt="ผลตรวจกระดาษคำตอบ">` : ''}
      <div style="margin-top:10px; display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
        <div>
          <div style="font-family:var(--font-heading); font-weight:700; font-size:1.02rem; color:var(--red-primary);">
            ${escapeHtml(res.studentId)} — ${escapeHtml(res.studentName)}
          </div>
          <div style="font-size:0.82rem; color:var(--text-secondary);">
            ชุด ${escapeHtml(res.examSet)} • ${escapeHtml(res.school || '-')} • ${new Date(res.updatedAt || res.createdAt).toLocaleTimeString('th-TH')}
            ${res.editedManually ? ' <span class="badge badge-warn">แก้ไขด้วยมือ</span>' : ''}
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-family:var(--font-heading); font-size:1.55rem; font-weight:700; color:var(--red-primary); line-height:1;">
            ${res.score}/${res.maxScore}
          </div>
          <div class="badge badge-gold" style="margin-top:4px;">${res.percentage}%</div>
        </div>
      </div>

      <div class="stat-pill-row">
        <div class="stat-pill ok"><span class="num">${res.correctCount}</span><span class="lbl">ถูก</span></div>
        <div class="stat-pill err"><span class="num">${res.wrongCount}</span><span class="lbl">ผิด</span></div>
        <div class="stat-pill warn"><span class="num">${res.blankCount}</span><span class="lbl">ว่าง</span></div>
        <div class="stat-pill info"><span class="num">${res.multiCount}</span><span class="lbl">ฝนซ้ำ</span></div>
      </div>

      ${warnHtml}

      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn btn-outline btn-sm" style="flex:1;" onclick="SA6Scanner.openManualReviewModal('${res.id}')">แก้ไขคำตอบด้วยมือ</button>
        <button class="btn btn-ghost btn-sm" onclick="SA6App.navigate('reports')">ดูตารางคะแนนรวม</button>
      </div>`;
  }

  // Modal แก้ไขผลตรวจด้วยมือ (Manual Review & Override)
  function openManualReviewModal(resultId) {
    const res = window.SA6DB.getById('results', resultId);
    if (!res) return;
    const exam = window.SA6DB.getById('exams', res.examId);
    if (!exam) return;
    const labels = window.SA6Exams.getChoiceLabels(exam);
    const setLabels = exam.setLabels || ['A'];
    const workingAnswers = JSON.parse(JSON.stringify(res.answers || []));

    window.SA6UI.openModal({
      title: `ตรวจสอบและแก้ไขด้วยมือ — ${res.studentId}`,
      size: 'modal-lg',
      body: `
        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label">รหัสประจำตัวสอบ</label>
            <input type="text" class="form-control" id="mrStudentId" value="${escapeAttr(res.studentId)}">
          </div>
          <div class="form-group">
            <label class="form-label">ชื่อ-สกุล (ค้นหาอัตโนมัติได้)</label>
            <input type="text" class="form-control" id="mrStudentName" value="${escapeAttr(res.studentName)}">
          </div>
          <div class="form-group">
            <label class="form-label">ชุดข้อสอบ</label>
            <select class="form-control" id="mrExamSet">
              ${setLabels.map(s => `<option value="${s}" ${s === res.examSet ? 'selected' : ''}>ชุด ${s}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="key-grid" style="max-height:360px;">
          ${workingAnswers
            .map(
              (a, idx) => `
              <div class="key-item" id="mrRow_${idx}">
                <div class="key-item-head">
                  <span class="key-qnum">ข้อ ${a.q}</span>
                  <div class="key-bubbles">
                    ${labels
                      .map((lbl) => {
                        const sel = (a.selected || []).includes(lbl);
                        return `<button type="button" class="key-bubble-btn ${sel ? 'selected' : ''}" data-qidx="${idx}" data-lbl="${lbl}" onclick="this.classList.toggle('selected')">${lbl}</button>`;
                      })
                      .join('')}
                  </div>
                </div>
                <div class="form-hint">เฉลย: ${(a.correctKeys || []).join('/') || '-'} • เดิม: ${a.status}</div>
              </div>`
            )
            .join('')}
        </div>
      `,
      buttons: [
        { label: 'ยกเลิก', className: 'btn-ghost', onClick: () => window.SA6UI.closeModal() },
        {
          label: 'คำนวณคะแนนใหม่และซิงก์',
          className: 'btn-primary',
          onClick: async () => {
            const newId = document.getElementById('mrStudentId').value.trim();
            let newName = document.getElementById('mrStudentName').value.trim();
            const stu = window.SA6DB.list('students').find((s) => s.studentId === newId);
            if (stu && (!newName || newName === 'ไม่พบรหัสในทะเบียน')) newName = stu.fullName;
            const newSet = document.getElementById('mrExamSet').value;

            const updatedRaw = workingAnswers.map((a, idx) => {
              const rowEl = document.getElementById(`mrRow_${idx}`);
              const selBtns = rowEl ? [...rowEl.querySelectorAll('.key-bubble-btn.selected')] : [];
              return { q: a.q, selected: selBtns.map((b) => b.dataset.lbl), confidence: 1 };
            });

            const regraded = window.SA6Exams.gradeAnswers(exam, newSet, updatedRaw);
            const saved = await window.SA6DB.upsert('results', {
              ...res,
              studentId: newId,
              studentName: newName || 'ไม่พบรหัสในทะเบียน',
              school: stu ? stu.school : res.school,
              room: stu ? stu.room : res.room,
              examSet: regraded.examSet,
              answers: regraded.answers,
              correctCount: regraded.correctCount,
              wrongCount: regraded.wrongCount,
              blankCount: regraded.blankCount,
              multiCount: regraded.multiCount,
              score: regraded.score,
              maxScore: regraded.maxScore,
              percentage: regraded.percentage,
              lowConfidenceItems: regraded.lowConfidenceItems,
              editedManually: true
            });

            lastResult = saved;
            renderLastResult(saved);
            window.SA6UI.closeModal();
            window.SA6UI.toast(`แก้ไขและคำนวณคะแนนใหม่เรียบร้อย (${saved.score}/${saved.maxScore})`, 'success');
            if (window.SA6Reports) window.SA6Reports.render();
          }
        }
      ]
    });
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function escapeAttr(str) {
    return escapeHtml(str);
  }

  return {
    render,
    enterAnswerKeyMode,
    exitAnswerKeyMode,
    toggleCamera,
    stopCamera,
    switchCamera,
    toggleTorch,
    setAutoCapture,
    captureAndProcess,
    handleBatchUpload,
    openManualReviewModal
  };
})();
