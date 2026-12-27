/* =====================================================================
   js/omr-engine.js — อัลกอริทึมประมวลผลภาพ OMR (OpenCV.js + jsQR + Canvas Fallback)
   ตรวจจับ 4 Corner Markers -> Perspective Transform -> QR Decode -> อ่านฟองสบู่แบบ Relative Thresholding
   ===================================================================== */

window.SA6OMREngine = (() => {
  function isOpenCVReady() {
    return Boolean(window.cv && typeof window.cv.Mat === 'function');
  }

  // เรียงจุดมุม 4 จุดเป็น [TL, TR, BR, BL]
  function orderCorners(pts) {
    const sumSorted = [...pts].sort((a, b) => (a.x + a.y) - (b.x + b.y));
    const diffSorted = [...pts].sort((a, b) => (a.y - a.x) - (b.y - b.x));
    return [
      sumSorted[0],  // Top-Left
      diffSorted[0], // Top-Right
      sumSorted[3],  // Bottom-Right
      diffSorted[3]  // Bottom-Left
    ];
  }

  // ตรวจจับ 4 Corner Markers สีดำด้วย OpenCV.js
  function detectCornersOpenCV(cv, srcMat) {
    const gray = new cv.Mat();
    const blurred = new cv.Mat();
    const thresh = new cv.Mat();
    const contours = new cv.MatVector();
    const hierarchy = new cv.Mat();
    const candidates = [];

    try {
      cv.cvtColor(srcMat, gray, cv.COLOR_RGBA2GRAY);
      cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
      cv.adaptiveThreshold(blurred, thresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 25, 10);

      cv.findContours(thresh, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      const imgArea = srcMat.rows * srcMat.cols;

      for (let i = 0; i < contours.size(); i++) {
        const cnt = contours.get(i);
        const area = cv.contourArea(cnt);
        if (area < imgArea * 0.00025 || area > imgArea * 0.05) {
          cnt.delete();
          continue;
        }
        const rect = cv.boundingRect(cnt);
        const aspect = rect.width / rect.height;
        const fillRatio = area / (rect.width * rect.height);
        if (aspect >= 0.72 && aspect <= 1.38 && fillRatio >= 0.68) {
          candidates.push({
            x: rect.x + rect.width / 2,
            y: rect.y + rect.height / 2,
            area,
            w: rect.width,
            h: rect.height
          });
        }
        cnt.delete();
      }

      if (candidates.length < 4) return null;

      // คัดเลือกจุดที่ใกล้มุมทั้ง 4 ของภาพมากที่สุด
      const cornersTarget = [
        { x: 0, y: 0 },
        { x: srcMat.cols, y: 0 },
        { x: srcMat.cols, y: srcMat.rows },
        { x: 0, y: srcMat.rows }
      ];

      const picked = [];
      const used = new Set();
      for (const target of cornersTarget) {
        let bestIdx = -1;
        let bestDist = Infinity;
        candidates.forEach((c, idx) => {
          if (used.has(idx)) return;
          const d = Math.hypot(c.x - target.x, c.y - target.y);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = idx;
          }
        });
        if (bestIdx >= 0) {
          used.add(bestIdx);
          picked.push({ x: candidates[bestIdx].x, y: candidates[bestIdx].y });
        }
      }

      if (picked.length < 4) return null;
      return orderCorners(picked);
    } finally {
      gray.delete();
      blurred.delete();
      thresh.delete();
      contours.delete();
      hierarchy.delete();
    }
  }

  // Fallback สำหรับตรวจจับ 4 จุดมุมด้วย Canvas โดยไม่ใช้ OpenCV
  function detectCornersQuick(imageData) {
    const { width, height, data } = imageData;
    const isDark = (x, y) => {
      const i = (y * width + x) * 4;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      return lum < 85;
    };

    const quads = [
      { sx: 0, ex: Math.floor(width * 0.28), sy: 0, ey: Math.floor(height * 0.28), tx: 0, ty: 0 },
      { sx: Math.floor(width * 0.72), ex: width, sy: 0, ey: Math.floor(height * 0.28), tx: width, ty: 0 },
      { sx: Math.floor(width * 0.72), ex: width, sy: Math.floor(height * 0.72), ey: height, tx: width, ty: height },
      { sx: 0, ex: Math.floor(width * 0.28), sy: Math.floor(height * 0.72), ey: height, tx: 0, ty: height }
    ];

    const step = 3;
    const picked = [];
    for (const q of quads) {
      let bestScore = -1;
      let bestPt = null;
      for (let y = q.sy + 6; y < q.ey - 6; y += step) {
        for (let x = q.sx + 6; x < q.ex - 6; x += step) {
          if (!isDark(x, y)) continue;
          // ตรวจสอบบริเวณรอบ ๆ ว่าเป็นบล็อกสีดำทึบหรือไม่
          let darkCnt = 0;
          for (let dy = -6; dy <= 6; dy += 3) {
            for (let dx = -6; dx <= 6; dx += 3) {
              if (isDark(x + dx, y + dy)) darkCnt++;
            }
          }
          if (darkCnt >= 18) {
            const dist = Math.hypot(x - q.tx, y - q.ty);
            const score = darkCnt * 100 - dist * 0.15;
            if (score > bestScore) {
              bestScore = score;
              bestPt = { x, y };
            }
          }
        }
      }
      if (bestPt) picked.push(bestPt);
    }
    return picked.length === 4 ? orderCorners(picked) : null;
  }

  // ถอดรหัส QR Code จากภาพเพื่อระบุ examId / templateId
  function decodeQRFromCanvas(canvas) {
    if (!window.jsQR) return null;
    try {
      const ctx = canvas.getContext('2d');
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = window.jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'dontInvert' });
      if (!code || !code.data) return null;
      try {
        return JSON.parse(code.data);
      } catch (e) {
        return { raw: code.data };
      }
    } catch (e) {
      return null;
    }
  }

  // ดึงภาพที่แบนตรงด้วย OpenCV Perspective Transform หรือ Canvas fallback
  function warpToNormalizedFrame(sourceCanvas, corners, aspectRatio) {
    const outW = 1000;
    const outH = Math.round(outW / (aspectRatio || 0.707));
    const warpedCanvas = document.createElement('canvas');
    warpedCanvas.width = outW;
    warpedCanvas.height = outH;

    if (isOpenCVReady() && corners && corners.length === 4) {
      const cv = window.cv;
      const src = cv.imread(sourceCanvas);
      const dst = new cv.Mat();
      const srcTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
        corners[0].x, corners[0].y,
        corners[1].x, corners[1].y,
        corners[2].x, corners[2].y,
        corners[3].x, corners[3].y
      ]);
      const dstTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
        0, 0,
        outW, 0,
        outW, outH,
        0, outH
      ]);
      const M = cv.getPerspectiveTransform(srcTri, dstTri);
      cv.warpPerspective(src, dst, M, new cv.Size(outW, outH), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255));
      cv.imshow(warpedCanvas, dst);
      src.delete(); dst.delete(); srcTri.delete(); dstTri.delete(); M.delete();
      return { warpedCanvas, warpedByOpenCV: true };
    }

    // Fallback กรณีไม่มี OpenCV: ใช้ bounding crop จาก corners หรือเต็มภาพ
    const ctx = warpedCanvas.getContext('2d');
    if (corners && corners.length === 4) {
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      ctx.drawImage(sourceCanvas, minX, minY, maxX - minX, maxY - minY, 0, 0, outW, outH);
    } else {
      ctx.drawImage(sourceCanvas, 0, 0, outW, outH);
    }
    return { warpedCanvas, warpedByOpenCV: false };
  }

  // วัดความเข้มแสง (Darkness Fill Ratio 0.0-1.0) ในวงกลมตามพิกัด Normalized
  function sampleBubbleDarkness(imgData, w, h, nx, ny, nr) {
    const cx = Math.round(nx * w);
    const cy = Math.round(ny * h);
    // ลดรัศมีลงเล็กน้อยเพื่อเลี่ยงขอบวงกลมที่พิมพ์ไว้
    const r = Math.max(2, Math.round(nr * Math.min(w, h) * 0.68));
    const data = imgData.data;

    let sumDark = 0;
    let count = 0;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const px = cx + dx;
        const py = cy + dy;
        if (px < 0 || py < 0 || px >= w || py >= h) continue;
        const idx = (py * w + px) * 4;
        const lum = (0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255;
        sumDark += 1 - lum;
        count++;
      }
    }
    return count > 0 ? sumDark / count : 0;
  }

  // จำแนกตัวเลือกที่ฝนด้วย Relative Thresholding เทียบกับค่าเฉลี่ยของแถวเดียวกัน
  function classifyRow(scores, opts = {}) {
    const minFill = opts.minFill ?? window.SA6_CONFIG.omr.defaultFillThreshold;
    const relDelta = opts.relDelta ?? window.SA6_CONFIG.omr.relativeDeltaThreshold;
    const multiGap = opts.multiGap ?? window.SA6_CONFIG.omr.multiGapThreshold;
    const lowConfGap = opts.lowConfGap ?? window.SA6_CONFIG.omr.lowConfidenceGap;

    const sorted = [...scores].sort((a, b) => b.fill - a.fill);
    if (!sorted.length) return { selected: [], status: 'BLANK', confidence: 1 };

    const top1 = sorted[0];
    const top2 = sorted[1] || { fill: 0 };
    const restAvg = sorted.length > 1
      ? sorted.slice(1).reduce((s, x) => s + x.fill, 0) / (sorted.length - 1)
      : 0;

    // ถือว่าเว้นว่างหากความเข้มสูงสุดต่ำกว่าเกณฑ์และไม่ต่างจากช่องอื่นชัดเจน
    if (top1.fill < minFill && (top1.fill - restAvg) < relDelta) {
      return { selected: [], status: 'BLANK', confidence: 0.9 };
    }

    // ตรวจจับการฝนซ้ำ (MULTIPLE)
    const filledItems = sorted.filter((s) => s.fill >= minFill && (top1.fill - s.fill) <= multiGap);
    if (filledItems.length > 1 && top2.fill >= minFill * 0.92) {
      return {
        selected: filledItems.map((f) => f.label),
        status: 'MULTIPLE',
        confidence: 0.45
      };
    }

    const gap = top1.fill - top2.fill;
    const confidence = Math.max(0.25, Math.min(0.99, Number((gap / 0.28).toFixed(2))));
    return {
      selected: [top1.label],
      status: gap < lowConfGap ? 'LOW_CONFIDENCE' : 'ANSWERED',
      confidence
    };
  }

  // ฟังก์ชันหลัก: ประมวลผลภาพกระดาษคำตอบ 1 แผ่น
  async function processSheet(sourceCanvas, template, exam) {
    const tpl = await window.SA6Designer.ensureTemplateNormalized(template);
    const nb = tpl.normalizedBubbles;
    if (!nb) throw new Error('ไม่พบพิกัด Normalized ของแม่แบบกระดาษคำตอบ');

    // 1. ตรวจจับ QR Code ก่อน (ถ้ามี)
    const qrData = decodeQRFromCanvas(sourceCanvas);

    // 2. ตรวจจับ 4 Corner Markers
    let corners = null;
    if (isOpenCVReady()) {
      const mat = window.cv.imread(sourceCanvas);
      try {
        corners = detectCornersOpenCV(window.cv, mat);
      } finally {
        mat.delete();
      }
    }
    if (!corners) {
      const sCtx = sourceCanvas.getContext('2d');
      const sData = sCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
      corners = detectCornersQuick(sData);
    }

    // 3. Perspective Transform ให้แบนตรงตามอัตราส่วนแม่แบบ
    const { warpedCanvas, warpedByOpenCV } = warpToNormalizedFrame(sourceCanvas, corners, nb.aspectRatio);
    const w = warpedCanvas.width;
    const h = warpedCanvas.height;
    const wCtx = warpedCanvas.getContext('2d');
    const imgData = wCtx.getImageData(0, 0, w, h);

    // 4. อ่านรหัสประจำตัวสอบ (Student ID)
    let studentId = '';
    if (Array.isArray(nb.studentId)) {
      nb.studentId.forEach((digitCol) => {
        const scores = digitCol.map((b) => ({
          label: b.digit,
          fill: sampleBubbleDarkness(imgData, w, h, b.x, b.y, b.r)
        }));
        const res = classifyRow(scores, { minFill: 0.32, relDelta: 0.12 });
        studentId += res.selected.length === 1 ? res.selected[0] : '?';
      });
    }

    // 5. อ่านชุดข้อสอบ (Exam Set)
    let examSet = exam?.setLabels?.[0] || 'A';
    if (Array.isArray(nb.examSet) && nb.examSet.length) {
      const setScores = nb.examSet.map((b) => ({
        label: b.label,
        fill: sampleBubbleDarkness(imgData, w, h, b.x, b.y, b.r)
      }));
      const setRes = classifyRow(setScores, { minFill: 0.32, relDelta: 0.1 });
      if (setRes.selected.length === 1) examSet = setRes.selected[0];
    }

    // 6. อ่านคำตอบทุกข้อ
    const rawAnswers = (nb.questions || []).map((qObj) => {
      const scores = qObj.bubbles.map((b) => ({
        label: b.label,
        fill: sampleBubbleDarkness(imgData, w, h, b.x, b.y, b.r),
        x: b.x,
        y: b.y,
        r: b.r
      }));
      const classified = classifyRow(scores);
      return {
        q: qObj.q,
        selected: classified.selected,
        status: classified.status,
        confidence: classified.confidence,
        bubbleCoords: scores
      };
    });

    // 7. ตรวจคะแนนเทียบเฉลย (หากมี exam)
    const gradedResult = exam
      ? window.SA6Exams.gradeAnswers(exam, examSet, rawAnswers)
      : { examSet, answers: rawAnswers, correctCount: 0, wrongCount: 0, blankCount: 0, multiCount: 0, score: 0, maxScore: 0, percentage: 0, lowConfidenceItems: [] };

    // 8. วาด Overlay สีเขียว/แดง/เหลือง ทับบนภาพที่ดึงตรงแล้ว
    drawFeedbackOverlay(wCtx, w, h, nb.questions || [], gradedResult.answers);

    return {
      cornersFound: Boolean(corners),
      warpedByOpenCV,
      qrData,
      studentId,
      examSet: gradedResult.examSet,
      graded: gradedResult,
      overlayDataUrl: warpedCanvas.toDataURL('image/jpeg', 0.82),
      rawAnswers
    };
  }

  function drawFeedbackOverlay(ctx, w, h, normQuestions, gradedAnswers) {
    normQuestions.forEach((qObj, idx) => {
      const g = gradedAnswers[idx];
      if (!g) return;
      const selected = g.selected || [];
      const correctKeys = g.correctKeys || [];

      qObj.bubbles.forEach((b) => {
        const cx = b.x * w;
        const cy = b.y * h;
        const r = b.r * Math.min(w, h) * 1.12;
        const isSel = selected.includes(b.label);
        const isKey = correctKeys.includes(b.label);

        if (g.status === 'CORRECT' && isSel) {
          drawCircle(ctx, cx, cy, r, '#16A34A', 'rgba(22,163,74,0.22)', 3);
        } else if (g.status === 'WRONG') {
          if (isSel) {
            drawCircle(ctx, cx, cy, r, '#DC2626', 'rgba(220,38,38,0.24)', 3);
            drawCross(ctx, cx, cy, r * 0.55, '#DC2626', 2.6);
          }
          if (isKey) {
            drawCircle(ctx, cx, cy, r, '#16A34A', 'rgba(22,163,74,0.16)', 3);
          }
        } else if (g.status === 'BLANK' || g.status === 'MULTIPLE' || g.status === 'LOW_CONFIDENCE') {
          if (isSel) {
            drawCircle(ctx, cx, cy, r, '#F59E0B', 'rgba(245,158,11,0.28)', 3);
          } else if (isKey) {
            drawCircle(ctx, cx, cy, r, '#16A34A', 'rgba(22,163,74,0.12)', 2.2);
          }
        }
      });
    });
  }

  function drawCircle(ctx, x, y, r, stroke, fill, lw) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  function drawCross(ctx, x, y, size, color, lw) {
    ctx.beginPath();
    ctx.moveTo(x - size, y - size);
    ctx.lineTo(x + size, y + size);
    ctx.moveTo(x + size, y - size);
    ctx.lineTo(x - size, y + size);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  // ตรวจจับมุมแบบเร็วสำหรับ Live Camera Auto-Capture
  function probeCornersFromVideo(videoEl) {
    if (!videoEl || !videoEl.videoWidth) return null;
    const probeCanvas = document.createElement('canvas');
    const scale = 420 / videoEl.videoWidth;
    probeCanvas.width = 420;
    probeCanvas.height = Math.round(videoEl.videoHeight * scale);
    const pCtx = probeCanvas.getContext('2d');
    pCtx.drawImage(videoEl, 0, 0, probeCanvas.width, probeCanvas.height);

    if (isOpenCVReady()) {
      const mat = window.cv.imread(probeCanvas);
      try {
        return detectCornersOpenCV(window.cv, mat);
      } catch (e) {
        return null;
      } finally {
        mat.delete();
      }
    }
    return detectCornersQuick(pCtx.getImageData(0, 0, probeCanvas.width, probeCanvas.height));
  }

  return {
    isOpenCVReady,
    probeCornersFromVideo,
    processSheet
  };
})();
