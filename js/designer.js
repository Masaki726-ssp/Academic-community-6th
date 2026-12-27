/* =====================================================================
   js/designer.js — เครื่องมือออกแบบกระดาษคำตอบ OMR แบบ Live Preview (WYSIWYG)
   รองรับ 4 Corner Fiducial Markers, QR Code, และบันทึกพิกัด Normalized (0.0-1.0)
   ===================================================================== */

window.SA6Designer = (() => {
  let logoImg = null;
  let currentTpl = null;
  let lastCanvasSize = { w: 1240, h: 1754 };

  // โหลดภาพโลโก้ assets/logo.png ครั้งเดียว
  function ensureLogo() {
    return new Promise((resolve) => {
      if (logoImg && logoImg.complete) return resolve(logoImg);
      const img = new Image();
      img.onload = () => {
        logoImg = img;
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = window.SA6_CONFIG.logoPath;
    });
  }

  function getDefaultTemplateFromStore() {
    const tpls = window.SA6DB.list('templates');
    if (currentTpl) {
      const updated = tpls.find((t) => t.id === currentTpl.id);
      if (updated) return JSON.parse(JSON.stringify(updated));
    }
    return tpls[0]
      ? JSON.parse(JSON.stringify(tpls[0]))
      : {
          id: 'tpl_sa6_a4_40',
          name: 'แบบมาตรฐาน SA6 — A4 (40 ข้อ)',
          paperSize: 'A4',
          layoutMode: 'single',
          headerConfig: {
            showLogo: true,
            projectTitle: 'โครงการสังคมวิชาการครั้งที่ 6 (Academic Society Project 6)',
            subjectLine: 'สาขาวิชาสังคมศึกษา คณะครุศาสตร์ มหาวิทยาลัยราชภัฏสวนสุนันทา',
            examTitle: 'กระดาษคำตอบแบบปรนัย (OMR Answer Sheet)',
            showName: true,
            showSchool: true,
            showRoom: true,
            showSeat: true,
            showDate: true
          },
          studentIdDigits: 5,
          showExamSet: true,
          examSetLabels: ['A', 'B', 'C', 'D'],
          questionCount: 40,
          choiceCount: 4,
          choiceLabelType: 'thai',
          choiceLabels: ['ก', 'ข', 'ค', 'ง'],
          columns: 2,
          bubbleRadius: 11,
          strokeWidth: 2,
          rowSpacing: 32,
          qrEnabled: true,
          markers: { size: 42, margin: 36 },
          normalizedBubbles: null
        };
  }

  function getPaperDimensions(paperSize, layoutMode) {
    // ความละเอียด 150 DPI เพื่อความคมชัดบนหน้าจอและส่งออก PDF 300 DPI ได้เร็ว
    if (paperSize === 'A5') return { w: 874, h: 1240 };
    if (layoutMode === 'half') return { w: 1240, h: 877 }; // ครึ่งหน้า A4 แนวนอน (วางได้ 2 แผ่น/หน้า A4)
    return { w: 1240, h: 1754 }; // A4 แนวตั้ง
  }

  function renderQRToCanvas(text, size) {
    return new Promise((resolve) => {
      if (!window.QRCode) return resolve(null);
      const temp = document.createElement('div');
      temp.style.position = 'fixed';
      temp.style.left = '-9999px';
      document.body.appendChild(temp);
      try {
        new window.QRCode(temp, {
          text,
          width: size,
          height: size,
          colorDark: '#000000',
          colorLight: '#ffffff',
          correctLevel: window.QRCode.CorrectLevel.M
        });
        setTimeout(() => {
          const cv = temp.querySelector('canvas');
          const img = temp.querySelector('img');
          const out = cv || img || null;
          document.body.removeChild(temp);
          resolve(out);
        }, 40);
      } catch (e) {
        document.body.removeChild(temp);
        resolve(null);
      }
    });
  }

  // วาดกระดาษคำตอบลง Canvas และคืนค่าพิกัด Normalized เทียบกรอบ 4 Corner Markers
  async function drawSheet(canvas, tpl, examIdForQr = '') {
    await ensureLogo();
    const { w, h } = getPaperDimensions(tpl.paperSize, tpl.layoutMode);
    lastCanvasSize = { w, h };
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // กรอบพื้นที่ทำงานจาก 4 Corner Fiducial Markers (Quiet Zone สีขาวรอบนอก)
    const mSize = Number(tpl.markers?.size) || 40;
    const mMargin = Number(tpl.markers?.margin) || 34;

    const corners = {
      tl: { x: mMargin, y: mMargin },
      tr: { x: w - mMargin - mSize, y: mMargin },
      bl: { x: mMargin, y: h - mMargin - mSize },
      br: { x: w - mMargin - mSize, y: h - mMargin - mSize }
    };

    // วาด 4 Corner Markers สีดำสนิท
    ctx.fillStyle = '#000000';
    Object.values(corners).forEach((c) => {
      ctx.fillRect(c.x, c.y, mSize, mSize);
    });

    // กรอบอ้างอิง Normalized (0.0 - 1.0) คือพื้นที่ระหว่างจุดกึ่งกลางของมาร์กเกอร์ 4 มุม
    const frameX = mMargin + mSize / 2;
    const frameY = mMargin + mSize / 2;
    const frameW = w - (mMargin + mSize / 2) * 2;
    const frameH = h - (mMargin + mSize / 2) * 2;

    const norm = (x, y, r) => ({
      x: Number(((x - frameX) / frameW).toFixed(5)),
      y: Number(((y - frameY) / frameH).toFixed(5)),
      r: Number((r / Math.min(frameW, frameH)).toFixed(5))
    });

    // เส้นขอบบางภายในกรอบ
    const innerPad = 24;
    const x0 = frameX + innerPad;
    const y0 = frameY + innerPad;
    const iw = frameW - innerPad * 2;

    ctx.strokeStyle = '#7B0018';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x0, y0, iw, frameH - innerPad * 2);

    // ================= Header Section =================
    let cursorY = y0 + 14;
    const hc = tpl.headerConfig || {};
    const isCompact = tpl.layoutMode === 'half' || tpl.paperSize === 'A5';

    // แถบสีแดงเลือดหมูหัวกระดาษ
    const headerBarH = isCompact ? 86 : 112;
    ctx.fillStyle = '#7B0018';
    ctx.fillRect(x0 + 8, cursorY, iw - 16, headerBarH);
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(x0 + 8, cursorY + headerBarH - 5, iw - 16, 5);

    let titleStartX = x0 + 24;
    if (hc.showLogo && logoImg) {
      const lSize = headerBarH - 22;
      ctx.drawImage(logoImg, x0 + 20, cursorY + 9, lSize, lSize);
      titleStartX = x0 + 32 + lSize;
    }

    const qrSize = tpl.qrEnabled ? headerBarH - 20 : 0;
    const titleMaxW = iw - (titleStartX - x0) - (tpl.qrEnabled ? qrSize + 36 : 24);

    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${isCompact ? 18 : 23}px Prompt, Sarabun, sans-serif`;
    ctx.fillText(hc.projectTitle || 'โครงการสังคมวิชาการครั้งที่ 6', titleStartX, cursorY + 12, titleMaxW);

    ctx.fillStyle = '#FEF9C3';
    ctx.font = `500 ${isCompact ? 13 : 16}px Sarabun, sans-serif`;
    ctx.fillText(hc.subjectLine || 'สาขาวิชาสังคมศึกษา คณะครุศาสตร์ มหาวิทยาลัยราชภัฏสวนสุนันทา', titleStartX, cursorY + (isCompact ? 38 : 46), titleMaxW);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `600 ${isCompact ? 13 : 15}px Prompt, sans-serif`;
    ctx.fillText(hc.examTitle || 'กระดาษคำตอบแบบปรนัย (OMR Answer Sheet)', titleStartX, cursorY + (isCompact ? 59 : 74), titleMaxW);

    if (tpl.qrEnabled) {
      const qrPayload = JSON.stringify({ t: tpl.id, e: examIdForQr || '' });
      const qrEl = await renderQRToCanvas(qrPayload, qrSize);
      const qx = x0 + iw - qrSize - 18;
      const qy = cursorY + 8;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(qx - 4, qy - 4, qrSize + 8, qrSize + 8);
      if (qrEl) {
        ctx.drawImage(qrEl, qx, qy, qrSize, qrSize);
      } else {
        ctx.strokeStyle = '#000';
        ctx.strokeRect(qx, qy, qrSize, qrSize);
      }
    }

    cursorY += headerBarH + 14;

    // ================= Student Info Fields & ID Grid =================
    const topZoneStartY = cursorY;
    const digits = Math.max(4, Math.min(10, Number(tpl.studentIdDigits) || 5));
    const idBubbleR = isCompact ? 7.5 : 9.5;
    const idColGap = isCompact ? 21 : 27;
    const idRowGap = isCompact ? 18 : 23;
    const idBoxW = digits * idColGap + 30;
    const idBoxH = (isCompact ? 26 : 32) + 10 * idRowGap + 14;

    // กล่องรหัสประจำตัวสอบ (ฝั่งขวา)
    const idBoxX = x0 + iw - idBoxW - 14;
    ctx.strokeStyle = '#7B0018';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(idBoxX, topZoneStartY, idBoxW, idBoxH);
    ctx.fillStyle = '#FDF2F4';
    ctx.fillRect(idBoxX + 1, topZoneStartY + 1, idBoxW - 2, isCompact ? 24 : 28);
    ctx.fillStyle = '#7B0018';
    ctx.font = `700 ${isCompact ? 12 : 14}px Prompt, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('รหัสประจำตัวสอบ', idBoxX + idBoxW / 2, topZoneStartY + 5);

    const normalizedStudentId = []; // array of digits -> array of 10 bubbles
    const idGridTopY = topZoneStartY + (isCompact ? 34 : 40);

    for (let d = 0; d < digits; d++) {
      const cx = idBoxX + 26 + d * idColGap;
      // ช่องเขียนตัวเลขด้านบน
      ctx.strokeStyle = '#6B7280';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - idColGap / 2 + 2, topZoneStartY + (isCompact ? 25 : 29), idColGap - 4, isCompact ? 16 : 20);

      const digitBubbles = [];
      for (let num = 0; num <= 9; num++) {
        const cy = idGridTopY + (isCompact ? 18 : 22) + num * idRowGap + idBubbleR;
        ctx.beginPath();
        ctx.arc(cx, cy, idBubbleR, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = Number(tpl.strokeWidth) || 1.6;
        ctx.strokeStyle = '#1F2937';
        ctx.stroke();

        ctx.fillStyle = '#374151';
        ctx.font = `600 ${isCompact ? 9 : 11}px Prompt, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(num), cx, cy + 0.5);

        digitBubbles.push({ digit: String(num), ...norm(cx, cy, idBubbleR) });
      }
      normalizedStudentId.push(digitBubbles);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    // กล่องข้อมูลผู้เข้าสอบ (ฝั่งซ้าย)
    const infoBoxW = idBoxX - x0 - 26;
    ctx.strokeStyle = '#9CA3AF';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x0 + 14, topZoneStartY, infoBoxW, isCompact ? 132 : 164);

    let infoY = topZoneStartY + 12;
    const lineStep = isCompact ? 26 : 33;
    ctx.fillStyle = '#1F2937';
    ctx.font = `600 ${isCompact ? 13 : 16}px Sarabun, sans-serif`;

    const drawFieldLine = (label, x, y, wLen) => {
      ctx.fillText(label, x, y);
      const lw = ctx.measureText(label).width + 6;
      ctx.strokeStyle = '#6B7280';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + lw, y + (isCompact ? 17 : 21));
      ctx.lineTo(x + wLen, y + (isCompact ? 17 : 21));
      ctx.stroke();
    };

    if (hc.showName !== false) {
      drawFieldLine('ชื่อ-นามสกุล:', x0 + 26, infoY, infoBoxW - 24);
      infoY += lineStep;
    }
    if (hc.showSchool !== false) {
      drawFieldLine('โรงเรียน:', x0 + 26, infoY, infoBoxW - 24);
      infoY += lineStep;
    }
    if (hc.showRoom !== false || hc.showSeat !== false) {
      const halfW = (infoBoxW - 36) / 2;
      if (hc.showRoom !== false) drawFieldLine('ห้องสอบ:', x0 + 26, infoY, halfW);
      if (hc.showSeat !== false) drawFieldLine('เลขที่นั่ง:', x0 + 30 + halfW, infoY, halfW - 6);
      infoY += lineStep;
    }
    if (hc.showDate !== false) {
      drawFieldLine('วันที่สอบ:', x0 + 26, infoY, infoBoxW - 24);
    }

    // กล่องฝนชุดข้อสอบ (Exam Set A/B/C/D)
    const normalizedExamSet = [];
    if (tpl.showExamSet !== false) {
      const setBoxY = topZoneStartY + (isCompact ? 142 : 176);
      const setBoxH = isCompact ? 54 : 66;
      ctx.strokeStyle = '#7B0018';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x0 + 14, setBoxY, infoBoxW, setBoxH);
      ctx.fillStyle = '#FEF9C3';
      ctx.fillRect(x0 + 15, setBoxY + 1, infoBoxW - 2, setBoxH - 2);

      ctx.fillStyle = '#7B0018';
      ctx.font = `700 ${isCompact ? 13 : 16}px Prompt, sans-serif`;
      ctx.fillText('ชุดข้อสอบ:', x0 + 26, setBoxY + (setBoxH / 2) - 9);

      const sets = tpl.examSetLabels || ['A', 'B', 'C', 'D'];
      const sr = isCompact ? 12 : 15;
      const startSetX = x0 + (isCompact ? 120 : 155);
      const gapSetX = Math.min(72, (infoBoxW - 140) / sets.length);

      sets.forEach((lbl, idx) => {
        const cx = startSetX + idx * gapSetX;
        const cy = setBoxY + setBoxH / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, sr, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#7B0018';
        ctx.stroke();

        ctx.fillStyle = '#1F2937';
        ctx.font = `700 ${isCompact ? 12 : 15}px Prompt, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, cx, cy + 0.5);
        normalizedExamSet.push({ label: lbl, ...norm(cx, cy, sr) });
      });
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    }

    // คำชี้แจงการฝน
    const instrY = topZoneStartY + idBoxH + 10;
    ctx.fillStyle = '#374151';
    ctx.font = `500 ${isCompact ? 11 : 13}px Sarabun, sans-serif`;
    ctx.fillText('คำชี้แจง: ใช้ดินสอ 2B ขึ้นไปฝนให้เต็มวงกลมและดำสนิท ตัวอย่างที่ถูกต้อง: ●   ห้ามขีด ✓ หรือ ✗', x0 + 16, instrY);

    // ================= Answer Grid Section =================
    const gridTopY = instrY + (isCompact ? 22 : 28);
    const gridBottomY = frameY + frameH - innerPad - 18;
    const gridAvailH = Math.max(200, gridBottomY - gridTopY);

    const qCount = Math.max(5, Math.min(120, Number(tpl.questionCount) || 40));
    const cCount = Number(tpl.choiceCount) || 4;
    const cLabels = (window.SA6_CONFIG.choiceLabelSets[tpl.choiceLabelType || 'thai'] || ['ก', 'ข', 'ค', 'ง', 'จ']).slice(0, cCount);
    const cols = Math.max(1, Math.min(4, Number(tpl.columns) || 2));
    const perCol = Math.ceil(qCount / cols);

    const colGap = 18;
    const colW = (iw - 28 - colGap * (cols - 1)) / cols;
    const desiredRowH = Number(tpl.rowSpacing) || 32;
    const maxRowH = (gridAvailH - 36) / perCol;
    const rowH = Math.max(16, Math.min(desiredRowH, maxRowH));
    const bubbleR = Math.max(5.5, Math.min(Number(tpl.bubbleRadius) || 11, rowH * 0.42, (colW - 58) / (cCount * 2.55)));
    const bubbleGap = Math.min(bubbleR * 2.75, (colW - 58) / cCount);

    const normalizedQuestions = [];

    for (let col = 0; col < cols; col++) {
      const startQ = col * perCol + 1;
      const endQ = Math.min(qCount, (col + 1) * perCol);
      if (startQ > qCount) break;

      const cxLeft = x0 + 14 + col * (colW + colGap);
      ctx.strokeStyle = '#7B0018';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(cxLeft, gridTopY, colW, (endQ - startQ + 1) * rowH + 30);

      // หัวตารางคอลัมน์
      ctx.fillStyle = '#7B0018';
      ctx.fillRect(cxLeft + 1, gridTopY + 1, colW - 2, 26);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${Math.min(13, Math.max(10, rowH * 0.45))}px Prompt, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ข้อ', cxLeft + 24, gridTopY + 14);

      const firstBubbleX = cxLeft + 52 + bubbleR;
      cLabels.forEach((lbl, ci) => {
        ctx.fillText(lbl, firstBubbleX + ci * bubbleGap, gridTopY + 14);
      });

      for (let q = startQ; q <= endQ; q++) {
        const localIdx = q - startQ;
        const ry = gridTopY + 28 + localIdx * rowH + rowH / 2;

        // สลับพื้นหลังจาง ๆ เพื่ออ่านง่าย
        if (localIdx % 2 === 1) {
          ctx.fillStyle = '#F9FAFB';
          ctx.fillRect(cxLeft + 2, ry - rowH / 2, colW - 4, rowH);
        }

        // เลขข้อ
        ctx.fillStyle = '#1F2937';
        ctx.font = `700 ${Math.min(14, Math.max(9.5, rowH * 0.48))}px Prompt, sans-serif`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(q), cxLeft + 36, ry + 0.5);

        const qBubbles = [];
        cLabels.forEach((lbl, ci) => {
          const bx = firstBubbleX + ci * bubbleGap;
          ctx.beginPath();
          ctx.arc(bx, ry, bubbleR, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.lineWidth = Number(tpl.strokeWidth) || 1.8;
          ctx.strokeStyle = '#1F2937';
          ctx.stroke();

          ctx.fillStyle = '#4B5563';
          ctx.font = `600 ${Math.min(12, Math.max(8, bubbleR * 0.98))}px Prompt, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, bx, ry + 0.5);

          qBubbles.push({ label: lbl, ...norm(bx, ry, bubbleR) });
        });
        normalizedQuestions.push({ q, bubbles: qBubbles });
      }
    }

    // ข้อความท้ายกระดาษ
    ctx.fillStyle = '#6B7280';
    ctx.font = '500 11px Sarabun, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('SA6 OMR — โครงการสังคมวิชาการครั้งที่ 6 | กรุณาอย่าพับหรือทำรอยเปื้อนบริเวณกรอบสีดำทั้ง 4 มุม', frameX + frameW / 2, frameY + frameH - 4);
    ctx.textAlign = 'left';

    const normalizedBubbles = {
      aspectRatio: Number((frameW / frameH).toFixed(5)),
      studentId: normalizedStudentId,
      examSet: normalizedExamSet,
      questions: normalizedQuestions
    };

    return { normalizedBubbles, frame: { frameX, frameY, frameW, frameH }, size: { w, h } };
  }

  function render() {
    const ctrlWrap = document.getElementById('designerControlsContainer');
    const canvas = document.getElementById('sheetPreviewCanvas');
    if (!ctrlWrap || !canvas) return;

    currentTpl = getDefaultTemplateFromStore();
    const exams = window.SA6DB.list('exams');
    const hc = currentTpl.headerConfig || {};

    ctrlWrap.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">ตั้งค่ากระดาษคำตอบ OMR</h3>
          <button class="btn btn-sm btn-primary" onclick="SA6Designer.saveTemplate()">บันทึกแม่แบบ</button>
        </div>

        <div class="form-group">
          <label class="form-label">ชื่อแม่แบบกระดาษ</label>
          <input type="text" class="form-control" id="desName" value="${escapeAttr(currentTpl.name)}">
        </div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label">ขนาดกระดาษ</label>
            <select class="form-control" id="desPaper" onchange="SA6Designer.liveUpdate()">
              <option value="A4" ${currentTpl.paperSize === 'A4' ? 'selected' : ''}>A4</option>
              <option value="A5" ${currentTpl.paperSize === 'A5' ? 'selected' : ''}>A5</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">การจัดวาง</label>
            <select class="form-control" id="desLayout" onchange="SA6Designer.liveUpdate()">
              <option value="single" ${currentTpl.layoutMode === 'single' ? 'selected' : ''}>1 แผ่น / หน้า</option>
              <option value="half" ${currentTpl.layoutMode === 'half' ? 'selected' : ''}>ครึ่ง A4 (2 แผ่น/หน้า)</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">เชื่อม QR Code กับชุดข้อสอบ (เลือกได้)</label>
          <select class="form-control" id="desExamLink" onchange="SA6Designer.liveUpdate()">
            <option value="">-- ไม่ผูกชุดข้อสอบเฉพาะ --</option>
            ${exams.map(e => `<option value="${e.id}">${escapeHtml(e.title)}</option>`).join('')}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label">หัวกระดาษบรรทัดที่ 1</label>
          <input type="text" class="form-control" id="desProjectTitle" value="${escapeAttr(hc.projectTitle || '')}" oninput="SA6Designer.liveUpdate()">
        </div>
        <div class="form-group">
          <label class="form-label">หัวกระดาษบรรทัดที่ 2</label>
          <input type="text" class="form-control" id="desSubjectLine" value="${escapeAttr(hc.subjectLine || '')}" oninput="SA6Designer.liveUpdate()">
        </div>
        <div class="form-group">
          <label class="form-label">หัวกระดาษบรรทัดที่ 3</label>
          <input type="text" class="form-control" id="desExamTitle" value="${escapeAttr(hc.examTitle || '')}" oninput="SA6Designer.liveUpdate()">
        </div>

        <div style="display:flex; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
          <label class="form-check"><input type="checkbox" id="desLogo" ${hc.showLogo !== false ? 'checked' : ''} onchange="SA6Designer.liveUpdate()"> โลโก้</label>
          <label class="form-check"><input type="checkbox" id="desQR" ${currentTpl.qrEnabled !== false ? 'checked' : ''} onchange="SA6Designer.liveUpdate()"> QR Code</label>
          <label class="form-check"><input type="checkbox" id="desShowSet" ${currentTpl.showExamSet !== false ? 'checked' : ''} onchange="SA6Designer.liveUpdate()"> ชุดข้อสอบ</label>
          <label class="form-check"><input type="checkbox" id="desShowName" ${hc.showName !== false ? 'checked' : ''} onchange="SA6Designer.liveUpdate()"> ชื่อ-สกุล</label>
          <label class="form-check"><input type="checkbox" id="desShowSchool" ${hc.showSchool !== false ? 'checked' : ''} onchange="SA6Designer.liveUpdate()"> โรงเรียน</label>
          <label class="form-check"><input type="checkbox" id="desShowRoom" ${hc.showRoom !== false ? 'checked' : ''} onchange="SA6Designer.liveUpdate()"> ห้องสอบ</label>
          <label class="form-check"><input type="checkbox" id="desShowSeat" ${hc.showSeat !== false ? 'checked' : ''} onchange="SA6Designer.liveUpdate()"> เลขที่</label>
          <label class="form-check"><input type="checkbox" id="desShowDate" ${hc.showDate !== false ? 'checked' : ''} onchange="SA6Designer.liveUpdate()"> วันที่</label>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label">หลักรหัสประจำตัวสอบ</label>
            <input type="number" min="4" max="10" class="form-control" id="desDigits" value="${currentTpl.studentIdDigits || 5}" onchange="SA6Designer.liveUpdate()">
          </div>
          <div class="form-group">
            <label class="form-label">จำนวนข้อ</label>
            <input type="number" min="5" max="120" class="form-control" id="desQCount" value="${currentTpl.questionCount || 40}" onchange="SA6Designer.liveUpdate()">
          </div>
        </div>

        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label">ตัวเลือก</label>
            <select class="form-control" id="desCCount" onchange="SA6Designer.liveUpdate()">
              <option value="4" ${currentTpl.choiceCount == 4 ? 'selected' : ''}>4 ตัวเลือก</option>
              <option value="5" ${currentTpl.choiceCount == 5 ? 'selected' : ''}>5 ตัวเลือก</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">ป้ายกำกับ</label>
            <select class="form-control" id="desCType" onchange="SA6Designer.liveUpdate()">
              <option value="thai" ${currentTpl.choiceLabelType === 'thai' ? 'selected' : ''}>ก ข ค ง</option>
              <option value="alpha" ${currentTpl.choiceLabelType === 'alpha' ? 'selected' : ''}>A B C D</option>
              <option value="number" ${currentTpl.choiceLabelType === 'number' ? 'selected' : ''}>1 2 3 4</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">คอลัมน์</label>
            <select class="form-control" id="desCols" onchange="SA6Designer.liveUpdate()">
              <option value="1" ${currentTpl.columns == 1 ? 'selected' : ''}>1</option>
              <option value="2" ${currentTpl.columns == 2 ? 'selected' : ''}>2</option>
              <option value="3" ${currentTpl.columns == 3 ? 'selected' : ''}>3</option>
              <option value="4" ${currentTpl.columns == 4 ? 'selected' : ''}>4</option>
            </select>
          </div>
        </div>

        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label">ขนาดวง</label>
            <input type="number" min="7" max="15" class="form-control" id="desRadius" value="${currentTpl.bubbleRadius || 11}" onchange="SA6Designer.liveUpdate()">
          </div>
          <div class="form-group">
            <label class="form-label">ความหนาเส้น</label>
            <input type="number" step="0.5" min="1" max="3.5" class="form-control" id="desStroke" value="${currentTpl.strokeWidth || 2}" onchange="SA6Designer.liveUpdate()">
          </div>
          <div class="form-group">
            <label class="form-label">ระยะบรรทัด</label>
            <input type="number" min="18" max="48" class="form-control" id="desSpacing" value="${currentTpl.rowSpacing || 32}" onchange="SA6Designer.liveUpdate()">
          </div>
        </div>

        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">
          <button class="btn btn-gold btn-block" onclick="SA6Designer.exportPDF()">ส่งออก PDF คมชัด (Print-Ready)</button>
          <button class="btn btn-outline btn-block" onclick="SA6Designer.printSheet()">สั่งพิมพ์กระดาษคำตอบทันที</button>
        </div>
      </div>`;

    liveUpdate();
  }

  function readControlsIntoTemplate() {
    if (!currentTpl) currentTpl = getDefaultTemplateFromStore();
    currentTpl.name = document.getElementById('desName')?.value.trim() || currentTpl.name;
    currentTpl.paperSize = document.getElementById('desPaper')?.value || 'A4';
    currentTpl.layoutMode = document.getElementById('desLayout')?.value || 'single';
    currentTpl.studentIdDigits = Number(document.getElementById('desDigits')?.value) || 5;
    currentTpl.questionCount = Number(document.getElementById('desQCount')?.value) || 40;
    currentTpl.choiceCount = Number(document.getElementById('desCCount')?.value) || 4;
    currentTpl.choiceLabelType = document.getElementById('desCType')?.value || 'thai';
    currentTpl.choiceLabels = (window.SA6_CONFIG.choiceLabelSets[currentTpl.choiceLabelType] || ['ก','ข','ค','ง','จ']).slice(0, currentTpl.choiceCount);
    currentTpl.columns = Number(document.getElementById('desCols')?.value) || 2;
    currentTpl.bubbleRadius = Number(document.getElementById('desRadius')?.value) || 11;
    currentTpl.strokeWidth = Number(document.getElementById('desStroke')?.value) || 2;
    currentTpl.rowSpacing = Number(document.getElementById('desSpacing')?.value) || 32;
    currentTpl.qrEnabled = Boolean(document.getElementById('desQR')?.checked);
    currentTpl.showExamSet = Boolean(document.getElementById('desShowSet')?.checked);

    currentTpl.headerConfig = {
      showLogo: Boolean(document.getElementById('desLogo')?.checked),
      projectTitle: document.getElementById('desProjectTitle')?.value || '',
      subjectLine: document.getElementById('desSubjectLine')?.value || '',
      examTitle: document.getElementById('desExamTitle')?.value || '',
      showName: Boolean(document.getElementById('desShowName')?.checked),
      showSchool: Boolean(document.getElementById('desShowSchool')?.checked),
      showRoom: Boolean(document.getElementById('desShowRoom')?.checked),
      showSeat: Boolean(document.getElementById('desShowSeat')?.checked),
      showDate: Boolean(document.getElementById('desShowDate')?.checked)
    };
  }

  async function liveUpdate() {
    const canvas = document.getElementById('sheetPreviewCanvas');
    if (!canvas) return;
    readControlsIntoTemplate();
    const examId = document.getElementById('desExamLink')?.value || '';
    const { normalizedBubbles } = await drawSheet(canvas, currentTpl, examId);
    currentTpl.normalizedBubbles = normalizedBubbles;
  }

  async function saveTemplate() {
    await liveUpdate();
    if (!currentTpl) return;
    const saved = await window.SA6DB.upsert('templates', currentTpl);
    currentTpl = saved;
    window.SA6UI.toast(`บันทึกแม่แบบ "${saved.name}" พร้อมพิกัด Normalized เรียบร้อย`, 'success');
    if (window.SA6App) window.SA6App.refreshSelectors();
  }

  async function ensureTemplateNormalized(tpl) {
    if (tpl.normalizedBubbles && tpl.normalizedBubbles.questions?.length) return tpl;
    const offscreen = document.createElement('canvas');
    const { normalizedBubbles } = await drawSheet(offscreen, tpl, '');
    tpl.normalizedBubbles = normalizedBubbles;
    await window.SA6DB.upsert('templates', tpl);
    return tpl;
  }

  async function printSheet() {
    await liveUpdate();
    const canvas = document.getElementById('sheetPreviewCanvas');
    const dataUrl = canvas.toDataURL('image/png', 1.0);
    const mount = document.getElementById('printMount');
    if (currentTpl.layoutMode === 'half') {
      mount.innerHTML = `
        <div class="print-page print-sheet-raw">
          <img src="${dataUrl}" class="print-sheet-img" style="border-bottom:1px dashed #9CA3AF;">
          <img src="${dataUrl}" class="print-sheet-img">
        </div>`;
    } else {
      mount.innerHTML = `<div class="print-page print-sheet-raw"><img src="${dataUrl}" class="print-sheet-img"></div>`;
    }
    window.print();
  }

  async function exportPDF() {
    await liveUpdate();
    const canvas = document.getElementById('sheetPreviewCanvas');
    if (!window.jspdf || !window.jspdf.jsPDF) {
      window.SA6UI.toast('กำลังใช้โหมดพิมพ์ PDF ของเบราว์เซอร์', 'info');
      return printSheet();
    }
    const { jsPDF } = window.jspdf;
    const format = currentTpl.paperSize === 'A5' ? 'a5' : 'a4';
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format });
    const imgData = canvas.toDataURL('image/png', 1.0);
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    if (currentTpl.layoutMode === 'half') {
      doc.addImage(imgData, 'PNG', 0, 0, pageW, pageH / 2);
      doc.setDrawColor(150);
      doc.setLineDashPattern([2, 2], 0);
      doc.line(0, pageH / 2, pageW, pageH / 2);
      doc.addImage(imgData, 'PNG', 0, pageH / 2, pageW, pageH / 2);
    } else {
      doc.addImage(imgData, 'PNG', 0, 0, pageW, pageH);
    }

    const filename = `SA6-OMR-${currentTpl.paperSize}-${currentTpl.questionCount}Q.pdf`;
    doc.save(filename);
    window.SA6UI.toast(`ส่งออกไฟล์ ${filename} เรียบร้อย`, 'success');
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function escapeAttr(str) {
    return escapeHtml(str);
  }

  return {
    render,
    liveUpdate,
    saveTemplate,
    drawSheet,
    ensureTemplateNormalized,
    printSheet,
    exportPDF
  };
})();
