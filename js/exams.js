/* =====================================================================
   js/exams.js — จัดการชุดข้อสอบ เฉลย Smart Paste และการให้คะแนนขั้นสูง
   ===================================================================== */

window.SA6Exams = (() => {
  let activeExamId = null;
  let activeSet = 'A';

  function getChoiceLabels(exam) {
    const type = exam.choiceLabelType || 'thai';
    const base = window.SA6_CONFIG.choiceLabelSets[type] || window.SA6_CONFIG.choiceLabelSets.thai;
    return base.slice(0, Number(exam.choiceCount) || 4);
  }

  // แปลงป้ายกำกับตัวเลือกใด ๆ ให้ตรงกับรูปแบบของชุดข้อสอบ (รองรับ ก-จ / A-E / 1-5)
  function normalizeChoiceToken(token, exam) {
    const raw = String(token || '').trim().toUpperCase();
    const map = {
      'ก': 0, 'A': 0, '1': 0,
      'ข': 1, 'B': 1, '2': 1,
      'ค': 2, 'C': 2, '3': 2,
      'ง': 3, 'D': 3, '4': 3,
      'จ': 4, 'E': 4, '5': 4
    };
    const idx = map[raw];
    const labels = getChoiceLabels(exam);
    if (idx === undefined || idx >= labels.length) return null;
    return labels[idx];
  }

  function createEmptyKey(questionCount, defaultWeight = 1) {
    const arr = [];
    for (let i = 1; i <= questionCount; i++) {
      arr.push({ q: i, keys: [], weight: defaultWeight, type: 'normal' });
    }
    return arr;
  }

  // ฟังก์ชันคำนวณคะแนนกลาง ใช้ร่วมกันทั้ง Scanner, Manual Edit และ Reports
  function gradeAnswers(exam, examSet, scannedAnswers) {
    const setKey = exam.answerKeys?.[examSet] ? examSet : (exam.setLabels?.[0] || 'A');
    const keyItems = exam.answerKeys?.[setKey] || [];
    const rule = exam.scoringRule || { pointsPerQuestion: 1, negativeMarking: false, negativePenalty: 0.25 };
    const defaultWeight = Number(rule.pointsPerQuestion) || 1;
    const negEnabled = Boolean(rule.negativeMarking);
    const negPenalty = Number(rule.negativePenalty) || 0;

    let correctCount = 0;
    let wrongCount = 0;
    let blankCount = 0;
    let multiCount = 0;
    let score = 0;
    let maxScore = 0;
    const lowConfidenceItems = [];

    const graded = keyItems.map((kItem, idx) => {
      const weight = kItem.weight !== undefined && kItem.weight !== '' ? Number(kItem.weight) : defaultWeight;
      const type = kItem.type || 'normal';
      const scan = scannedAnswers[idx] || { q: kItem.q, selected: [], confidence: 0, status: 'BLANK' };
      const selected = Array.isArray(scan.selected) ? scan.selected : [];
      const confidence = scan.confidence !== undefined ? Number(scan.confidence) : 1;

      if (type === 'drop') {
        return {
          q: kItem.q,
          selected,
          correctKeys: kItem.keys || [],
          status: 'DROP',
          confidence,
          itemScore: 0
        };
      }

      maxScore += weight;

      if (type === 'bonus') {
        correctCount++;
        score += weight;
        return {
          q: kItem.q,
          selected,
          correctKeys: kItem.keys || [],
          status: 'BONUS',
          confidence,
          itemScore: weight
        };
      }

      if (selected.length === 0) {
        blankCount++;
        return {
          q: kItem.q,
          selected,
          correctKeys: kItem.keys || [],
          status: 'BLANK',
          confidence,
          itemScore: 0
        };
      }

      if (selected.length > 1) {
        multiCount++;
        lowConfidenceItems.push(kItem.q);
        const itemScore = negEnabled ? -negPenalty : 0;
        score += itemScore;
        return {
          q: kItem.q,
          selected,
          correctKeys: kItem.keys || [],
          status: 'MULTIPLE',
          confidence: Math.min(confidence, 0.5),
          itemScore
        };
      }

      const pick = selected[0];
      const validKeys = Array.isArray(kItem.keys) ? kItem.keys : [];
      const isCorrect = validKeys.includes(pick);

      if (confidence < 0.6) lowConfidenceItems.push(kItem.q);

      if (isCorrect) {
        correctCount++;
        score += weight;
        return {
          q: kItem.q,
          selected,
          correctKeys: validKeys,
          status: 'CORRECT',
          confidence,
          itemScore: weight
        };
      } else {
        wrongCount++;
        const itemScore = negEnabled ? -negPenalty : 0;
        score += itemScore;
        return {
          q: kItem.q,
          selected,
          correctKeys: validKeys,
          status: 'WRONG',
          confidence,
          itemScore
        };
      }
    });

    const finalScore = Math.max(0, Number(score.toFixed(2)));
    const finalMax = Number(maxScore.toFixed(2));
    const percentage = finalMax > 0 ? Number(((finalScore / finalMax) * 100).toFixed(2)) : 0;

    return {
      examSet: setKey,
      answers: graded,
      correctCount,
      wrongCount,
      blankCount,
      multiCount,
      score: finalScore,
      maxScore: finalMax,
      percentage,
      lowConfidenceItems: [...new Set(lowConfidenceItems)]
    };
  }

  function getActiveExam() {
    const exams = window.SA6DB.list('exams');
    if (activeExamId) {
      const found = exams.find((e) => e.id === activeExamId);
      if (found) return found;
    }
    return exams[0] || null;
  }

  function render() {
    const listWrap = document.getElementById('examsListContainer');
    const editorWrap = document.getElementById('examKeyEditorContainer');
    if (!listWrap || !editorWrap) return;

    const exams = window.SA6DB.list('exams');
    const results = window.SA6DB.list('results');

    if (!exams.length) {
      listWrap.innerHTML = `
        <div class="empty-state">
          <h4>ยังไม่มีชุดข้อสอบในระบบ</h4>
          <p>กดปุ่ม "สร้างชุดข้อสอบใหม่" เพื่อเริ่มต้นกำหนดเฉลยและจำนวนข้อ</p>
        </div>`;
      editorWrap.innerHTML = '';
      return;
    }

    if (!activeExamId || !exams.some((e) => e.id === activeExamId)) {
      activeExamId = exams[0].id;
    }
    const exam = exams.find((e) => e.id === activeExamId);
    const setLabels = exam.setLabels || ['A'];
    if (!setLabels.includes(activeSet)) activeSet = setLabels[0];

    listWrap.innerHTML = exams
      .map((ex) => {
        const scannedCount = results.filter((r) => r.examId === ex.id).length;
        const isSelected = ex.id === activeExamId;
        const typeLabel = ex.choiceLabelType === 'alpha' ? 'A-E' : ex.choiceLabelType === 'number' ? '1-5' : 'ก-จ';
        return `
          <div class="card" style="margin-bottom:10px; border-left:5px solid ${isSelected ? '#FACC15' : '#7B0018'}; background:${isSelected ? '#FFFDF2' : '#FFFFFF'}; cursor:pointer;" onclick="SA6Exams.selectExam('${ex.id}')">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
              <div>
                <div style="font-family:var(--font-heading); font-weight:700; color:var(--red-primary); font-size:0.98rem;">
                  ${escapeHtml(ex.title)}
                </div>
                <div style="font-size:0.84rem; color:var(--text-secondary); margin-top:2px;">
                  ${escapeHtml(ex.subject || '-')} • ${escapeHtml(ex.gradeLevel || '-')}
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
                  <span class="badge badge-red">${ex.questionCount} ข้อ</span>
                  <span class="badge badge-gold">${ex.choiceCount} ตัวเลือก (${typeLabel})</span>
                  <span class="badge badge-info">${(ex.setLabels || ['A']).length} ชุด (${(ex.setLabels || ['A']).join('/')})</span>
                  <span class="badge badge-green">ตรวจแล้ว ${scannedCount} แผ่น</span>
                </div>
              </div>
              <div style="display:flex; gap:6px; flex-wrap:wrap;" onclick="event.stopPropagation();">
                <button class="btn btn-sm btn-ghost" onclick="SA6Exams.openExamModal('${ex.id}')">แก้ไข</button>
                <button class="btn btn-sm btn-ghost" onclick="SA6Exams.duplicateExam('${ex.id}')">ทำสำเนา</button>
                <button class="btn btn-sm btn-danger" onclick="SA6Exams.deleteExam('${ex.id}')">ลบ</button>
              </div>
            </div>
          </div>`;
      })
      .join('');

    renderKeyEditor(exam);
  }

  function renderKeyEditor(exam) {
    const editorWrap = document.getElementById('examKeyEditorContainer');
    const labels = getChoiceLabels(exam);
    const setLabels = exam.setLabels || ['A'];
    if (!exam.answerKeys) exam.answerKeys = {};
    if (!exam.answerKeys[activeSet]) {
      exam.answerKeys[activeSet] = createEmptyKey(exam.questionCount, exam.scoringRule?.pointsPerQuestion || 1);
    }
    const items = exam.answerKeys[activeSet];
    const filledCount = items.filter((i) => i.type === 'bonus' || i.type === 'drop' || (i.keys && i.keys.length > 0)).length;

    editorWrap.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">เฉลยคำตอบ: ${escapeHtml(exam.title)}</h3>
            <p class="card-subtitle">ชุด ${activeSet} — กรอกเฉลยแล้ว ${filledCount}/${exam.questionCount} ข้อ ${exam.scoringRule?.negativeMarking ? `• หักข้อผิด -${exam.scoringRule.negativePenalty}` : ''}</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-sm btn-outline" onclick="SA6Exams.openSmartPasteModal()">Smart Paste</button>
            <label class="btn btn-sm btn-ghost" style="cursor:pointer;">
              นำเข้า Excel/CSV
              <input type="file" accept=".csv,.xlsx,.xls" class="hidden" onchange="SA6Exams.importKeyFile(event)">
            </label>
            <button class="btn btn-sm btn-gold" onclick="SA6Exams.startScanAnswerKey()">สแกนเฉลยจากกระดาษ</button>
            <button class="btn btn-sm btn-primary" onclick="SA6Exams.saveCurrentKey()">บันทึกเฉลย</button>
          </div>
        </div>

        <div class="tabs" style="margin-bottom:12px;">
          ${setLabels
            .map(
              (s) => `<button class="tab-btn ${s === activeSet ? 'active' : ''}" onclick="SA6Exams.selectSet('${s}')">ชุด ${s}</button>`
            )
            .join('')}
        </div>

        <div class="alert alert-info" style="font-size:0.83rem;">
          <div>
            <strong>เคล็ดลับ:</strong> คลิกเลือกตัวเลือกได้มากกว่า 1 ข้อเพื่อตั้งเป็น <em>Multi-Key</em> (ถูกหลายข้อ) หรือเปลี่ยนสถานะเป็น <em>Bonus</em> (แจกฟรี) / <em>Drop</em> (ยกเลิกข้อ)
          </div>
        </div>

        <div class="key-grid">
          ${items
            .map((item, idx) => {
              const cls = item.type === 'bonus' ? 'is-bonus' : item.type === 'drop' ? 'is-drop' : '';
              return `
              <div class="key-item ${cls}">
                <div class="key-item-head">
                  <span class="key-qnum">ข้อ ${item.q}</span>
                  <div class="key-bubbles">
                    ${labels
                      .map((lbl) => {
                        const sel = (item.keys || []).includes(lbl);
                        return `<button type="button" class="key-bubble-btn ${sel ? 'selected' : ''}" onclick="SA6Exams.toggleKeyBubble(${idx}, '${lbl}')">${lbl}</button>`;
                      })
                      .join('')}
                  </div>
                </div>
                <div class="key-meta">
                  <label>น้ำหนัก:</label>
                  <input type="number" step="0.25" min="0" value="${item.weight ?? exam.scoringRule?.pointsPerQuestion ?? 1}" style="width:58px;" onchange="SA6Exams.updateKeyMeta(${idx}, 'weight', this.value)">
                  <select onchange="SA6Exams.updateKeyMeta(${idx}, 'type', this.value)">
                    <option value="normal" ${item.type === 'normal' ? 'selected' : ''}>ปกติ/Multi</option>
                    <option value="bonus" ${item.type === 'bonus' ? 'selected' : ''}>Bonus (ฟรี)</option>
                    <option value="drop" ${item.type === 'drop' ? 'selected' : ''}>Drop (ยกเลิก)</option>
                  </select>
                </div>
              </div>`;
            })
            .join('')}
        </div>
      </div>`;
  }

  function selectExam(id) {
    activeExamId = id;
    const exam = window.SA6DB.getById('exams', id);
    activeSet = exam?.setLabels?.[0] || 'A';
    render();
  }

  function selectSet(setLabel) {
    activeSet = setLabel;
    render();
  }

  function toggleKeyBubble(idx, label) {
    const exam = getActiveExam();
    if (!exam) return;
    const item = exam.answerKeys[activeSet][idx];
    if (!item.keys) item.keys = [];
    if (item.keys.includes(label)) {
      item.keys = item.keys.filter((k) => k !== label);
    } else {
      item.keys.push(label);
    }
    window.SA6DB.upsert('exams', exam);
    renderKeyEditor(exam);
  }

  function updateKeyMeta(idx, field, value) {
    const exam = getActiveExam();
    if (!exam) return;
    const item = exam.answerKeys[activeSet][idx];
    if (field === 'weight') item.weight = Number(value) || 0;
    else item[field] = value;
    window.SA6DB.upsert('exams', exam);
    renderKeyEditor(exam);
  }

  async function saveCurrentKey() {
    const exam = getActiveExam();
    if (!exam) return;
    await window.SA6DB.upsert('exams', exam);
    window.SA6UI.toast(`บันทึกเฉลย "${exam.title}" ชุด ${activeSet} แล้ว`, 'success');
  }

  function openExamModal(editId = null) {
    const existing = editId ? window.SA6DB.getById('exams', editId) : null;
    const templates = window.SA6DB.list('templates');

    const title = existing ? existing.title : '';
    const subject = existing ? existing.subject : 'สังคมศึกษา ศาสนา และวัฒนธรรม';
    const gradeLevel = existing ? existing.gradeLevel : 'มัธยมศึกษาตอนปลาย (ม.4–ม.6)';
    const qCount = existing ? existing.questionCount : 40;
    const cCount = existing ? existing.choiceCount : 4;
    const cType = existing ? existing.choiceLabelType : 'thai';
    const sCount = existing ? (existing.setLabels || ['A']).length : 2;
    const pts = existing ? existing.scoringRule?.pointsPerQuestion ?? 1 : 1;
    const negOn = existing ? Boolean(existing.scoringRule?.negativeMarking) : false;
    const negVal = existing ? existing.scoringRule?.negativePenalty ?? 0.25 : 0.25;
    const tplId = existing ? existing.templateId : (templates[0]?.id || '');

    window.SA6UI.openModal({
      title: existing ? 'แก้ไขชุดข้อสอบ' : 'สร้างชุดข้อสอบใหม่',
      size: 'modal-lg',
      body: `
        <form id="examForm">
          <div class="form-group">
            <label class="form-label">ชื่อชุดข้อสอบ *</label>
            <input type="text" class="form-control" id="exTitle" value="${escapeAttr(title)}" placeholder="เช่น สังคมวิชาการ ครั้งที่ 6 รอบชิงชนะเลิศ" required>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">รายวิชา</label>
              <input type="text" class="form-control" id="exSubject" value="${escapeAttr(subject)}">
            </div>
            <div class="form-group">
              <label class="form-label">ระดับชั้น</label>
              <input type="text" class="form-control" id="exGrade" value="${escapeAttr(gradeLevel)}">
            </div>
          </div>
          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label">จำนวนข้อ (กำหนดเองได้)</label>
              <input type="number" class="form-control" id="exQCount" min="5" max="150" value="${qCount}">
              <div style="display:flex; gap:4px; flex-wrap:wrap; margin-top:4px;">
                ${[10,20,30,40,50,60,100].map(n => `<button type="button" class="btn btn-sm btn-ghost" style="padding:2px 7px;font-size:0.72rem;" onclick="document.getElementById('exQCount').value=${n}">${n}</button>`).join('')}
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">จำนวนตัวเลือก</label>
              <select class="form-control" id="exCCount">
                <option value="4" ${cCount == 4 ? 'selected' : ''}>4 ตัวเลือก</option>
                <option value="5" ${cCount == 5 ? 'selected' : ''}>5 ตัวเลือก</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">รูปแบบป้ายกำกับ</label>
              <select class="form-control" id="exCType">
                <option value="thai" ${cType === 'thai' ? 'selected' : ''}>ก ข ค ง (จ)</option>
                <option value="alpha" ${cType === 'alpha' ? 'selected' : ''}>A B C D (E)</option>
                <option value="number" ${cType === 'number' ? 'selected' : ''}>1 2 3 4 (5)</option>
              </select>
            </div>
          </div>
          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label">จำนวนชุดข้อสอบ</label>
              <select class="form-control" id="exSetCount">
                <option value="1" ${sCount === 1 ? 'selected' : ''}>1 ชุด (A)</option>
                <option value="2" ${sCount === 2 ? 'selected' : ''}>2 ชุด (A, B)</option>
                <option value="3" ${sCount === 3 ? 'selected' : ''}>3 ชุด (A, B, C)</option>
                <option value="4" ${sCount === 4 ? 'selected' : ''}>4 ชุด (A, B, C, D)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">คะแนนต่อข้อ (ค่าเริ่มต้น)</label>
              <input type="number" step="0.25" min="0.25" class="form-control" id="exPoints" value="${pts}">
            </div>
            <div class="form-group">
              <label class="form-label">แม่แบบกระดาษคำตอบ</label>
              <select class="form-control" id="exTemplate">
                ${templates.map(t => `<option value="${t.id}" ${t.id === tplId ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="card" style="background:#FFFDF2; border-color:#FDE047; margin-bottom:0; padding:12px;">
            <label class="form-check">
              <input type="checkbox" id="exNegOn" ${negOn ? 'checked' : ''} onchange="document.getElementById('exNegWrap').classList.toggle('hidden', !this.checked)">
              <strong>เปิดใช้การหักคะแนนเมื่อตอบผิด (Negative Marking)</strong>
            </label>
            <div id="exNegWrap" class="${negOn ? '' : 'hidden'}" style="margin-top:8px; max-width:220px;">
              <label class="form-label">หักคะแนนต่อข้อที่ผิด</label>
              <input type="number" step="0.05" min="0" class="form-control" id="exNegVal" value="${negVal}">
            </div>
          </div>
        </form>
      `,
      buttons: [
        { label: 'ยกเลิก', className: 'btn-ghost', onClick: () => window.SA6UI.closeModal() },
        {
          label: existing ? 'บันทึกการแก้ไข' : 'สร้างชุดข้อสอบ',
          className: 'btn-primary',
          onClick: async () => {
            const name = document.getElementById('exTitle').value.trim();
            if (!name) {
              window.SA6UI.toast('กรุณากรอกชื่อชุดข้อสอบ', 'warning');
              return;
            }
            const questionCount = Math.max(5, Math.min(150, Number(document.getElementById('exQCount').value) || 40));
            const choiceCount = Number(document.getElementById('exCCount').value) || 4;
            const choiceLabelType = document.getElementById('exCType').value;
            const setCount = Number(document.getElementById('exSetCount').value) || 1;
            const setLabels = ['A', 'B', 'C', 'D'].slice(0, setCount);
            const pointsPerQuestion = Number(document.getElementById('exPoints').value) || 1;
            const negativeMarking = document.getElementById('exNegOn').checked;
            const negativePenalty = Number(document.getElementById('exNegVal').value) || 0;
            const templateId = document.getElementById('exTemplate').value;

            const answerKeys = existing?.answerKeys ? JSON.parse(JSON.stringify(existing.answerKeys)) : {};
            setLabels.forEach((s) => {
              const oldList = answerKeys[s] || [];
              const nextList = [];
              for (let q = 1; q <= questionCount; q++) {
                const found = oldList.find((x) => x.q === q);
                nextList.push(found || { q, keys: [], weight: pointsPerQuestion, type: 'normal' });
              }
              answerKeys[s] = nextList;
            });

            const payload = {
              ...(existing || {}),
              title: name,
              subject: document.getElementById('exSubject').value.trim(),
              gradeLevel: document.getElementById('exGrade').value.trim(),
              questionCount,
              choiceCount,
              choiceLabelType,
              setCount,
              setLabels,
              scoringRule: { pointsPerQuestion, negativeMarking, negativePenalty },
              answerKeys,
              templateId
            };

            const saved = await window.SA6DB.upsert('exams', payload);
            activeExamId = saved.id;
            activeSet = setLabels[0];
            window.SA6UI.closeModal();
            window.SA6UI.toast(existing ? 'อัปเดตชุดข้อสอบแล้ว' : 'สร้างชุดข้อสอบใหม่เรียบร้อย', 'success');
            render();
            if (window.SA6App) window.SA6App.refreshSelectors();
          }
        }
      ]
    });
  }

  async function duplicateExam(id) {
    const src = window.SA6DB.getById('exams', id);
    if (!src) return;
    const copy = JSON.parse(JSON.stringify(src));
    delete copy.id;
    copy.title = `${src.title} (สำเนา)`;
    copy.createdAt = new Date().toISOString();
    const saved = await window.SA6DB.upsert('exams', copy);
    activeExamId = saved.id;
    window.SA6UI.toast('ทำสำเนาชุดข้อสอบเรียบร้อย', 'success');
    render();
    if (window.SA6App) window.SA6App.refreshSelectors();
  }

  function deleteExam(id) {
    const ex = window.SA6DB.getById('exams', id);
    if (!ex) return;
    window.SA6UI.confirmModal({
      title: 'ยืนยันการลบชุดข้อสอบ',
      message: `ต้องการลบ "${ex.title}" ใช่หรือไม่? (ผลการตรวจเดิมที่เชื่อมกับชุดข้อสอบนี้จะยังถูกเก็บไว้จนกว่าจะลบเอง)`,
      confirmText: 'ลบชุดข้อสอบ',
      confirmClass: 'btn-danger',
      onConfirm: async () => {
        await window.SA6DB.remove('exams', id);
        activeExamId = null;
        window.SA6UI.toast('ลบชุดข้อสอบเรียบร้อย', 'success');
        render();
        if (window.SA6App) window.SA6App.refreshSelectors();
      }
    });
  }

  function openSmartPasteModal() {
    const exam = getActiveExam();
    if (!exam) return;
    window.SA6UI.openModal({
      title: `Smart Paste เฉลย — ชุด ${activeSet}`,
      body: `
        <p class="form-hint" style="margin-bottom:10px;">
          วางเฉลยได้หลายรูปแบบ เช่น <code>1.ก 2.ข 3.ค</code> หรือ <code>1,A 2,B</code> หรือพิมพ์เรียงกัน <code>ก ข ค ง ก ข ...</code> (รองรับ Multi-Key เช่น <code>5.ก/ข</code>)
        </p>
        <textarea id="smartPasteInput" class="form-control" style="min-height:160px;" placeholder="ตัวอย่าง:\n1.ก 2.ข 3.ค 4.ง 5.ก/ค\nหรือ\nก ข ค ง ก ข ค ง"></textarea>
      `,
      buttons: [
        { label: 'ยกเลิก', className: 'btn-ghost', onClick: () => window.SA6UI.closeModal() },
        {
          label: 'นำเข้าเฉลย',
          className: 'btn-primary',
          onClick: async () => {
            const raw = document.getElementById('smartPasteInput').value.trim();
            if (!raw) return;
            const applied = applySmartPaste(exam, activeSet, raw);
            await window.SA6DB.upsert('exams', exam);
            window.SA6UI.closeModal();
            window.SA6UI.toast(`นำเข้าเฉลยสำเร็จ ${applied} ข้อ`, 'success');
            renderKeyEditor(exam);
          }
        }
      ]
    });
  }

  function applySmartPaste(exam, setLabel, rawText) {
    const items = exam.answerKeys[setLabel];
    let count = 0;

    // กรณีมีเลขข้อกำกับ เช่น 1.ก 2,A 3:ข 4)ก/ข
    const pairRegex = /(\d{1,3})\s*[.,:)\-\s]\s*([กขคงจA-Ea-e1-5](?:\s*[\/,]\s*[กขคงจA-Ea-e1-5])*)/g;
    const pairs = [...rawText.matchAll(pairRegex)];

    if (pairs.length >= 2) {
      pairs.forEach((m) => {
        const qNum = Number(m[1]);
        if (qNum >= 1 && qNum <= items.length) {
          const tokens = m[2].split(/[\/,\s]+/).map((t) => normalizeChoiceToken(t, exam)).filter(Boolean);
          if (tokens.length) {
            items[qNum - 1].keys = [...new Set(tokens)];
            items[qNum - 1].type = 'normal';
            count++;
          }
        }
      });
      return count;
    }

    // กรณีไม่มีเลขข้อ พิมพ์เรียงลำดับ เช่น ก ข ค ง หรือ กขคง
    let tokens = rawText.split(/[\s,;|\n]+/).filter(Boolean);
    if (tokens.length === 1 && tokens[0].length > 1) {
      tokens = tokens[0].split('');
    }
    tokens.forEach((tok, idx) => {
      if (idx >= items.length) return;
      const parts = tok.split('/').map((t) => normalizeChoiceToken(t, exam)).filter(Boolean);
      if (parts.length) {
        items[idx].keys = [...new Set(parts)];
        items[idx].type = 'normal';
        count++;
      }
    });
    return count;
  }

  function importKeyFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const exam = getActiveExam();
    if (!exam) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        let rows = [];
        if (window.XLSX) {
          const wb = window.XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
          const sheet = wb.Sheets[wb.SheetNames[0]];
          rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1 });
        } else {
          const text = new TextDecoder('utf-8').decode(e.target.result);
          rows = text.split(/\r?\n/).map((line) => line.split(','));
        }

        const items = exam.answerKeys[activeSet];
        let count = 0;
        rows.forEach((row) => {
          if (!row || row.length < 2) return;
          const qNum = parseInt(row[0], 10);
          if (!qNum || qNum < 1 || qNum > items.length) return;
          const ansRaw = String(row[1] || '').trim();
          const weightRaw = row[2];
          const typeRaw = String(row[3] || '').trim().toLowerCase();

          if (typeRaw === 'bonus') {
            items[qNum - 1].type = 'bonus';
            count++;
          } else if (typeRaw === 'drop') {
            items[qNum - 1].type = 'drop';
            count++;
          } else {
            const keys = ansRaw.split(/[\/,\s]+/).map((t) => normalizeChoiceToken(t, exam)).filter(Boolean);
            if (keys.length) {
              items[qNum - 1].keys = [...new Set(keys)];
              items[qNum - 1].type = 'normal';
              count++;
            }
          }
          if (weightRaw !== undefined && weightRaw !== '' && !isNaN(Number(weightRaw))) {
            items[qNum - 1].weight = Number(weightRaw);
          }
        });

        await window.SA6DB.upsert('exams', exam);
        window.SA6UI.toast(`นำเข้าเฉลยจากไฟล์สำเร็จ ${count} ข้อ`, 'success');
        renderKeyEditor(exam);
      } catch (err) {
        console.error(err);
        window.SA6UI.toast('ไม่สามารถอ่านไฟล์เฉลยได้ กรุณาตรวจสอบรูปแบบไฟล์', 'error');
      }
      event.target.value = '';
    };
    reader.readAsArrayBuffer(file);
  }

  function startScanAnswerKey() {
    const exam = getActiveExam();
    if (!exam) return;
    if (window.SA6Scanner) {
      window.SA6Scanner.enterAnswerKeyMode(exam.id, activeSet);
    }
    window.SA6App.navigate('scanner');
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function escapeAttr(str) {
    return escapeHtml(str);
  }

  return {
    getChoiceLabels,
    normalizeChoiceToken,
    gradeAnswers,
    getActiveExam,
    render,
    selectExam,
    selectSet,
    toggleKeyBubble,
    updateKeyMeta,
    saveCurrentKey,
    openExamModal,
    duplicateExam,
    deleteExam,
    openSmartPasteModal,
    importKeyFile,
    startScanAnswerKey
  };
})();
