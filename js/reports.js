/* =====================================================================
   js/reports.js — รายงานสรุปคะแนน สถิติ (X̄, Median, S.D.)
   วิเคราะห์ข้อสอบรายข้อ (Item Analysis: p, r, Distractor) และส่งออก Excel/CSV/PDF
   ===================================================================== */

window.SA6Reports = (() => {
  let activeTab = 'scores'; // 'scores' | 'items'
  let filterExamId = '';
  let filterRoom = '';
  let filterSet = '';
  let searchQ = '';
  let sortMode = 'score_desc';
  let histChart = null;

  function calcStats(scores) {
    if (!scores.length) {
      return { n: 0, mean: 0, median: 0, sd: 0, max: 0, min: 0 };
    }
    const sorted = [...scores].sort((a, b) => a - b);
    const n = sorted.length;
    const mean = sorted.reduce((s, x) => s + x, 0) / n;
    const mid = Math.floor(n / 2);
    const median = n % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    const variance = n > 1 ? sorted.reduce((s, x) => s + Math.pow(x - mean, 2), 0) / (n - 1) : 0;
    const sd = Math.sqrt(variance);
    return {
      n,
      mean: Number(mean.toFixed(2)),
      median: Number(median.toFixed(2)),
      sd: Number(sd.toFixed(2)),
      max: sorted[n - 1],
      min: sorted[0]
    };
  }

  // วิเคราะห์ข้อสอบรายข้อ (p, r กลุ่มสูง-ต่ำ 27%, Distractor Analysis)
  function computeItemAnalysis(exam, results) {
    if (!exam || !results.length) return [];
    const labels = window.SA6Exams.getChoiceLabels(exam);
    const sortedByScore = [...results].sort((a, b) => b.score - a.score);
    const n = sortedByScore.length;
    const gSize = Math.max(1, Math.round(n * 0.27));
    const upperGroup = sortedByScore.slice(0, gSize);
    const lowerGroup = sortedByScore.slice(Math.max(0, n - gSize));

    const items = [];
    for (let i = 0; i < exam.questionCount; i++) {
      const qNum = i + 1;
      let correctTotal = 0;
      const dist = {};
      labels.forEach((l) => (dist[l] = 0));
      dist['ว่าง/ซ้ำ'] = 0;

      results.forEach((r) => {
        const a = r.answers?.[i];
        if (!a) {
          dist['ว่าง/ซ้ำ']++;
          return;
        }
        if (a.status === 'CORRECT' || a.status === 'BONUS') correctTotal++;
        if (a.selected && a.selected.length === 1 && dist[a.selected[0]] !== undefined) {
          dist[a.selected[0]]++;
        } else {
          dist['ว่าง/ซ้ำ']++;
        }
      });

      const upperRight = upperGroup.filter((r) => {
        const a = r.answers?.[i];
        return a && (a.status === 'CORRECT' || a.status === 'BONUS');
      }).length;
      const lowerRight = lowerGroup.filter((r) => {
        const a = r.answers?.[i];
        return a && (a.status === 'CORRECT' || a.status === 'BONUS');
      }).length;

      const p = Number((correctTotal / n).toFixed(2));
      const rVal = Number(((upperRight - lowerRight) / gSize).toFixed(2));
      const distPct = {};
      Object.keys(dist).forEach((k) => {
        distPct[k] = Number(((dist[k] / n) * 100).toFixed(1));
      });

      // ตรวจสอบตัวลวงที่ใช้ไม่ได้ (คนเลือก < 5%)
      const keyRef = exam.answerKeys?.A?.[i]?.keys || [];
      const weakDistractors = labels.filter((l) => !keyRef.includes(l) && distPct[l] < 5);

      items.push({
        q: qNum,
        correctPct: Number((p * 100).toFixed(1)),
        p,
        r: rVal,
        distPct,
        weakDistractors,
        flag: p < 0.2 ? 'ยากเกินไป' : p > 0.8 ? 'ง่ายเกินไป' : rVal < 0.2 ? 'อำนาจจำแนกต่ำ' : 'ปกติ'
      });
    }
    return items;
  }

  function getFilteredResults() {
    const exams = window.SA6DB.list('exams');
    if (!filterExamId && exams.length) filterExamId = exams[0].id;
    let rows = window.SA6DB.list('results').filter((r) => !filterExamId || r.examId === filterExamId);
    if (filterRoom) rows = rows.filter((r) => r.room === filterRoom);
    if (filterSet) rows = rows.filter((r) => r.examSet === filterSet);
    if (searchQ) {
      const q = searchQ.toLowerCase();
      rows = rows.filter((r) => [r.studentId, r.studentName, r.school].some((v) => String(v || '').toLowerCase().includes(q)));
    }
    if (sortMode === 'score_desc') rows.sort((a, b) => b.score - a.score);
    else if (sortMode === 'score_asc') rows.sort((a, b) => a.score - b.score);
    else rows.sort((a, b) => String(a.studentId).localeCompare(String(b.studentId)));
    return rows;
  }

  function render() {
    const container = document.getElementById('reportsPageContainer');
    if (!container) return;

    const exams = window.SA6DB.list('exams');
    if (!filterExamId && exams.length) filterExamId = exams[0].id;
    const exam = exams.find((e) => e.id === filterExamId) || null;
    const allForExam = window.SA6DB.list('results').filter((r) => !filterExamId || r.examId === filterExamId);
    const rooms = [...new Set(allForExam.map((r) => r.room).filter(Boolean))].sort();
    const sets = [...new Set(allForExam.map((r) => r.examSet).filter(Boolean))].sort();
    const rows = getFilteredResults();
    const stats = calcStats(rows.map((r) => r.score));
    const itemStats = exam ? computeItemAnalysis(exam, rows) : [];
    const labels = exam ? window.SA6Exams.getChoiceLabels(exam) : ['ก', 'ข', 'ค', 'ง'];

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">รายงานผลคะแนนและวิเคราะห์ข้อสอบ (Analytics & Export)</h3>
            <p class="card-subtitle">${exam ? escapeHtml(exam.title) : 'ยังไม่มีชุดข้อสอบ'}</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-sm btn-success" onclick="SA6Reports.exportExcel()">ส่งออก Excel (.xlsx)</button>
            <button class="btn btn-sm btn-outline" onclick="SA6Reports.exportCSV()">ส่งออก CSV (UTF-8)</button>
            <button class="btn btn-sm btn-primary" onclick="SA6Reports.printSummaryReport()">พิมพ์ / PDF สรุปรายห้อง</button>
          </div>
        </div>

        <div class="grid grid-5" style="margin-bottom:16px;">
          <div class="kpi-card"><span class="kpi-label">ผู้เข้าสอบ (N)</span><span class="kpi-value">${stats.n}</span></div>
          <div class="kpi-card gold"><span class="kpi-label">ค่าเฉลี่ย (X̄)</span><span class="kpi-value">${stats.mean}</span></div>
          <div class="kpi-card"><span class="kpi-label">มัธยฐาน</span><span class="kpi-value">${stats.median}</span></div>
          <div class="kpi-card"><span class="kpi-label">ส่วนเบี่ยงเบน (S.D.)</span><span class="kpi-value">${stats.sd}</span></div>
          <div class="kpi-card green"><span class="kpi-label">สูงสุด / ต่ำสุด</span><span class="kpi-value">${stats.max} / ${stats.min}</span></div>
        </div>

        <div class="form-row-3" style="margin-bottom:12px;">
          <select class="form-control" onchange="SA6Reports.setFilter('exam', this.value)">
            ${exams.map(e => `<option value="${e.id}" ${e.id === filterExamId ? 'selected' : ''}>${escapeHtml(e.title)}</option>`).join('')}
          </select>
          <select class="form-control" onchange="SA6Reports.setFilter('room', this.value)">
            <option value="">-- ทุกห้องสอบ --</option>
            ${rooms.map(rm => `<option value="${escapeAttr(rm)}" ${rm === filterRoom ? 'selected' : ''}>${escapeHtml(rm)}</option>`).join('')}
          </select>
          <select class="form-control" onchange="SA6Reports.setFilter('set', this.value)">
            <option value="">-- ทุกชุดข้อสอบ --</option>
            ${sets.map(s => `<option value="${s}" ${s === filterSet ? 'selected' : ''}>ชุด ${s}</option>`).join('')}
          </select>
        </div>

        <div class="chart-box" style="margin-bottom:16px;">
          <canvas id="reportHistChart"></canvas>
        </div>

        <div class="tabs">
          <button class="tab-btn ${activeTab === 'scores' ? 'active' : ''}" onclick="SA6Reports.setTab('scores')">คะแนนรายบุคคล (${rows.length})</button>
          <button class="tab-btn ${activeTab === 'items' ? 'active' : ''}" onclick="SA6Reports.setTab('items')">วิเคราะห์ข้อสอบรายข้อ (Item Analysis)</button>
        </div>

        ${
          activeTab === 'scores'
            ? `
            <div class="form-row" style="margin-bottom:12px;">
              <input type="text" class="form-control" placeholder="ค้นหารหัส ชื่อ-สกุล หรือโรงเรียน..." value="${escapeAttr(searchQ)}" oninput="SA6Reports.setFilter('search', this.value)">
              <select class="form-control" onchange="SA6Reports.setFilter('sort', this.value)">
                <option value="score_desc" ${sortMode === 'score_desc' ? 'selected' : ''}>เรียงคะแนน มาก → น้อย</option>
                <option value="score_asc" ${sortMode === 'score_asc' ? 'selected' : ''}>เรียงคะแนน น้อย → มาก</option>
                <option value="id_asc" ${sortMode === 'id_asc' ? 'selected' : ''}>เรียงตามรหัสสอบ</option>
              </select>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th class="text-center">#</th>
                    <th>รหัสสอบ</th>
                    <th>ชื่อ-นามสกุล</th>
                    <th>โรงเรียน / ห้อง</th>
                    <th class="text-center">ชุด</th>
                    <th class="text-center">ถูก/ผิด/ว่าง</th>
                    <th class="text-right">คะแนน</th>
                    <th class="text-right">%</th>
                    <th class="text-center">จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    rows.length
                      ? rows
                          .map(
                            (r, idx) => `
                          <tr>
                            <td class="text-center">${idx + 1}</td>
                            <td><strong>${escapeHtml(r.studentId)}</strong></td>
                            <td>${escapeHtml(r.studentName)} ${r.editedManually ? '<span class="badge badge-warn">แก้ด้วยมือ</span>' : ''}</td>
                            <td>${escapeHtml(r.school || '-')}<div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(r.room || '-')}</div></td>
                            <td class="text-center"><span class="badge badge-gold">${escapeHtml(r.examSet)}</span></td>
                            <td class="text-center">${r.correctCount} / ${r.wrongCount} / ${r.blankCount}</td>
                            <td class="text-right"><strong>${r.score}/${r.maxScore}</strong></td>
                            <td class="text-right">${r.percentage}%</td>
                            <td class="text-center" style="white-space:nowrap;">
                              <button class="btn btn-sm btn-ghost" onclick="SA6Reports.viewEvidence('${r.id}')">ดูภาพ</button>
                              <button class="btn btn-sm btn-outline" onclick="SA6Reports.printIndividualSheet('${r.id}')">ใบแจ้งผล</button>
                              <button class="btn btn-sm btn-danger" onclick="SA6Reports.deleteResult('${r.id}')">ลบ</button>
                            </td>
                          </tr>`
                          )
                          .join('')
                      : `<tr><td colspan="9" class="text-center text-muted" style="padding:24px;">ยังไม่มีผลการตรวจสำหรับเงื่อนไขนี้</td></tr>`
                  }
                </tbody>
              </table>
            </div>`
            : `
            <div class="alert alert-info" style="font-size:0.83rem;">
              <div><strong>เกณฑ์การแปลผล:</strong> ค่าความยาก (p) เหมาะสมช่วง 0.20–0.80 | ค่าอำนาจจำแนก (r กลุ่มสูง-ต่ำ 27%) ≥ 0.20 ถือว่าจำแนกผู้เรียนได้ดี</div>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th class="text-center">ข้อ</th>
                    <th class="text-center">% ถูก</th>
                    <th class="text-center">ความยาก (p)</th>
                    <th class="text-center">จำแนก (r)</th>
                    ${labels.map(l => `<th class="text-center">${l} (%)</th>`).join('')}
                    <th class="text-center">ว่าง/ซ้ำ</th>
                    <th>ข้อสังเกต</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    itemStats.length
                      ? itemStats
                          .map((it) => {
                            const rowCls = it.flag === 'ปกติ' ? '' : 'row-warn';
                            const badgeCls = it.flag === 'ปกติ' ? 'badge-green' : 'badge-warn';
                            return `
                            <tr class="${rowCls}">
                              <td class="text-center"><strong>${it.q}</strong></td>
                              <td class="text-center">${it.correctPct}%</td>
                              <td class="text-center">${it.p}</td>
                              <td class="text-center">${it.r}</td>
                              ${labels.map(l => `<td class="text-center">${it.distPct[l]}%</td>`).join('')}
                              <td class="text-center">${it.distPct['ว่าง/ซ้ำ']}%</td>
                              <td><span class="badge ${badgeCls}">${it.flag}</span> ${it.weakDistractors.length ? `<span style="font-size:0.75rem;color:#92400E;">ลวงอ่อน: ${it.weakDistractors.join(',')}</span>` : ''}</td>
                            </tr>`;
                          })
                          .join('')
                      : `<tr><td colspan="${labels.length + 6}" class="text-center text-muted" style="padding:24px;">ยังไม่มีข้อมูลเพียงพอสำหรับวิเคราะห์ข้อสอบ</td></tr>`
                  }
                </tbody>
              </table>
            </div>`
        }
      </div>`;

    drawHistogram(rows, exam?.questionCount || 40);
  }

  function drawHistogram(rows, maxPts) {
    const cv = document.getElementById('reportHistChart');
    if (!cv || !window.Chart) return;
    if (histChart) histChart.destroy();

    const buckets = [
      { label: '0–20%', count: 0 },
      { label: '21–40%', count: 0 },
      { label: '41–60%', count: 0 },
      { label: '61–80%', count: 0 },
      { label: '81–100%', count: 0 }
    ];
    rows.forEach((r) => {
      const pct = Number(r.percentage) || 0;
      if (pct <= 20) buckets[0].count++;
      else if (pct <= 40) buckets[1].count++;
      else if (pct <= 60) buckets[2].count++;
      else if (pct <= 80) buckets[3].count++;
      else buckets[4].count++;
    });

    histChart = new window.Chart(cv, {
      type: 'bar',
      data: {
        labels: buckets.map((b) => b.label),
        datasets: [
          {
            label: 'จำนวนผู้เข้าสอบ (คน)',
            data: buckets.map((b) => b.count),
            backgroundColor: ['#DC2626', '#F59E0B', '#FACC15', '#990020', '#7B0018'],
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { beginAtZero: true, ticks: { stepSize: 1 } }
        }
      }
    });
  }

  function setTab(t) { activeTab = t; render(); }
  function setFilter(kind, val) {
    if (kind === 'exam') filterExamId = val;
    if (kind === 'room') filterRoom = val;
    if (kind === 'set') filterSet = val;
    if (kind === 'search') searchQ = val;
    if (kind === 'sort') sortMode = val;
    render();
  }

  function viewEvidence(id) {
    const r = window.SA6DB.getById('results', id);
    if (!r) return;
    window.SA6UI.openModal({
      title: `หลักฐานการตรวจ — ${r.studentId} ${r.studentName}`,
      size: 'modal-lg',
      body: `
        ${r.thumbnailDataUrl ? `<img src="${r.thumbnailDataUrl}" class="result-preview-img" style="margin-bottom:12px;">` : '<div class="alert alert-info">รายการนี้ไม่มีภาพถ่ายต้นฉบับแนบไว้ (ข้อมูลสาธิตหรือถูกลบภาพ)</div>'}
        <div class="stat-pill-row">
          <div class="stat-pill ok"><span class="num">${r.correctCount}</span><span class="lbl">ถูก</span></div>
          <div class="stat-pill err"><span class="num">${r.wrongCount}</span><span class="lbl">ผิด</span></div>
          <div class="stat-pill warn"><span class="num">${r.blankCount}</span><span class="lbl">ว่าง</span></div>
          <div class="stat-pill info"><span class="num">${r.score}/${r.maxScore}</span><span class="lbl">คะแนน</span></div>
        </div>
      `,
      buttons: [
        { label: 'แก้ไขคำตอบด้วยมือ', className: 'btn-outline', onClick: () => { window.SA6UI.closeModal(); window.SA6Scanner.openManualReviewModal(id); } },
        { label: 'ปิด', className: 'btn-primary', onClick: () => window.SA6UI.closeModal() }
      ]
    });
  }

  function deleteResult(id) {
    window.SA6UI.confirmModal({
      title: 'ลบผลการตรวจ',
      message: 'ต้องการลบผลการตรวจแผ่นนี้ใช่หรือไม่?',
      confirmText: 'ลบผลตรวจ',
      confirmClass: 'btn-danger',
      onConfirm: async () => {
        await window.SA6DB.remove('results', id);
        window.SA6UI.toast('ลบผลการตรวจเรียบร้อย', 'success');
        render();
      }
    });
  }

  function exportCSV() {
    const rows = getFilteredResults();
    const header = 'ลำดับ,รหัสประจำตัวสอบ,ชื่อ-นามสกุล,โรงเรียน,ห้องสอบ,ชุดข้อสอบ,ถูก,ผิด,ว่าง,ฝนซ้ำ,คะแนน,เต็ม,ร้อยละ\n';
    const body = rows
      .map((r, i) => [
        i + 1, r.studentId, `"${(r.studentName || '').replace(/"/g, '""')}"`,
        `"${(r.school || '').replace(/"/g, '""')}"`, `"${(r.room || '').replace(/"/g, '""')}"`,
        r.examSet, r.correctCount, r.wrongCount, r.blankCount, r.multiCount, r.score, r.maxScore, r.percentage
      ].join(','))
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + body], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `SA6-Scores-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    window.SA6UI.toast('ส่งออก CSV (UTF-8 BOM) เรียบร้อย', 'success');
  }

  function exportExcel() {
    if (!window.XLSX) {
      window.SA6UI.toast('ไม่พบไลบรารี SheetJS กำลังส่งออกเป็น CSV แทน', 'warning');
      return exportCSV();
    }
    const exam = window.SA6DB.getById('exams', filterExamId);
    const rows = getFilteredResults();
    const itemStats = exam ? computeItemAnalysis(exam, rows) : [];
    const labels = exam ? window.SA6Exams.getChoiceLabels(exam) : ['ก','ข','ค','ง'];

    const wb = window.XLSX.utils.book_new();

    // Sheet 1: สรุปคะแนนรายบุคคล
    const s1 = rows.map((r, i) => ({
      'ลำดับ': i + 1,
      'รหัสประจำตัวสอบ': r.studentId,
      'ชื่อ-นามสกุล': r.studentName,
      'โรงเรียน': r.school || '-',
      'ห้องสอบ': r.room || '-',
      'ชุดข้อสอบ': r.examSet,
      'ถูก': r.correctCount,
      'ผิด': r.wrongCount,
      'ว่าง': r.blankCount,
      'ฝนซ้ำ': r.multiCount,
      'คะแนนที่ได้': r.score,
      'คะแนนเต็ม': r.maxScore,
      'ร้อยละ': r.percentage
    }));
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(s1), 'สรุปคะแนน');

    // Sheet 2: วิเคราะห์ข้อสอบรายข้อ
    const s2 = itemStats.map((it) => {
      const obj = {
        'ข้อ': it.q,
        'ร้อยละตอบถูก': it.correctPct,
        'ความยาก (p)': it.p,
        'อำนาจจำแนก (r)': it.r
      };
      labels.forEach((l) => (obj[`ตัวเลือก ${l} (%)`] = it.distPct[l]));
      obj['ว่าง/ซ้ำ (%)'] = it.distPct['ว่าง/ซ้ำ'];
      obj['ข้อสังเกต'] = it.flag;
      return obj;
    });
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(s2), 'วิเคราะห์ข้อสอบ');

    // Sheet 3: คำตอบรายข้อ
    const s3 = rows.map((r) => {
      const obj = { 'รหัสสอบ': r.studentId, 'ชื่อ-นามสกุล': r.studentName, 'ชุด': r.examSet };
      (r.answers || []).forEach((a) => {
        obj[`ข้อ ${a.q}`] = (a.selected || []).join('/') || '-';
      });
      return obj;
    });
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(s3), 'คำตอบรายข้อ');

    window.XLSX.writeFile(wb, `SA6-Report-${Date.now()}.xlsx`);
    window.SA6UI.toast('ส่งออกไฟล์ Excel (.xlsx) แยก 3 Sheet เรียบร้อย', 'success');
  }

  function printSummaryReport() {
    const exam = window.SA6DB.getById('exams', filterExamId);
    const rows = getFilteredResults();
    const stats = calcStats(rows.map((r) => r.score));
    const mount = document.getElementById('printMount');
    mount.innerHTML = `
      <div class="print-page">
        <div class="print-report-header">
          <img src="${window.SA6_CONFIG.logoPath}" alt="Logo">
          <div>
            <h1 class="print-report-title">รายงานสรุปผลคะแนน — โครงการสังคมวิชาการครั้งที่ 6</h1>
            <p class="print-report-sub">${escapeHtml(exam?.title || '')} • ${window.SA6_CONFIG.department}</p>
            <p class="print-report-sub">ผู้เข้าสอบ ${stats.n} คน | X̄ = ${stats.mean} | Median = ${stats.median} | S.D. = ${stats.sd} | สูงสุด = ${stats.max} | ต่ำสุด = ${stats.min}</p>
          </div>
        </div>
        <table class="print-table">
          <thead>
            <tr>
              <th>#</th><th>รหัสสอบ</th><th>ชื่อ-นามสกุล</th><th>โรงเรียน</th><th>ห้อง</th><th>ชุด</th><th>ถูก/ผิด/ว่าง</th><th>คะแนน</th><th>%</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r, i) => `
              <tr>
                <td class="text-center">${i + 1}</td>
                <td>${escapeHtml(r.studentId)}</td>
                <td>${escapeHtml(r.studentName)}</td>
                <td>${escapeHtml(r.school || '-')}</td>
                <td>${escapeHtml(r.room || '-')}</td>
                <td class="text-center">${escapeHtml(r.examSet)}</td>
                <td class="text-center">${r.correctCount}/${r.wrongCount}/${r.blankCount}</td>
                <td class="text-right">${r.score}/${r.maxScore}</td>
                <td class="text-right">${r.percentage}%</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
    window.print();
  }

  function printIndividualSheet(resultId) {
    const r = window.SA6DB.getById('results', resultId);
    if (!r) return;
    const exam = window.SA6DB.getById('exams', r.examId);
    const mount = document.getElementById('printMount');
    mount.innerHTML = `
      <div class="print-page">
        <div class="print-report-header">
          <img src="${window.SA6_CONFIG.logoPath}" alt="Logo">
          <div>
            <h1 class="print-report-title">ใบแจ้งผลสอบรายบุคคล (Individual Score Sheet)</h1>
            <p class="print-report-sub">โครงการสังคมวิชาการครั้งที่ 6 — ${window.SA6_CONFIG.department}</p>
          </div>
        </div>
        <p style="font-size:11pt;">
          <strong>รหัสประจำตัวสอบ:</strong> ${escapeHtml(r.studentId)} &nbsp;&nbsp;
          <strong>ชื่อ-นามสกุล:</strong> ${escapeHtml(r.studentName)}<br>
          <strong>โรงเรียน:</strong> ${escapeHtml(r.school || '-')} &nbsp;&nbsp;
          <strong>ห้องสอบ:</strong> ${escapeHtml(r.room || '-')} &nbsp;&nbsp;
          <strong>ชุดข้อสอบ:</strong> ${escapeHtml(r.examSet)}<br>
          <strong>วิชา/ชุดข้อสอบ:</strong> ${escapeHtml(exam?.title || '-')}
        </p>
        <div style="border:2px solid #7B0018; background:#FEF9C3; padding:12px; border-radius:8px; margin:12px 0; font-size:13pt; text-align:center;">
          คะแนนที่ได้: <strong>${r.score} / ${r.maxScore}</strong> (${r.percentage}%) &nbsp;|&nbsp;
          ถูก ${r.correctCount} ข้อ • ผิด ${r.wrongCount} ข้อ • ว่าง ${r.blankCount} ข้อ
        </div>
        <table class="print-table">
          <thead><tr><th>ข้อ</th><th>คำตอบที่ฝน</th><th>เฉลย</th><th>ผลลัพธ์</th><th>ข้อ</th><th>คำตอบที่ฝน</th><th>เฉลย</th><th>ผลลัพธ์</th></tr></thead>
          <tbody>
            ${(() => {
              const ans = r.answers || [];
              const half = Math.ceil(ans.length / 2);
              let html = '';
              for (let i = 0; i < half; i++) {
                const a1 = ans[i];
                const a2 = ans[i + half];
                html += `<tr>
                  <td class="text-center">${a1.q}</td><td class="text-center">${(a1.selected || []).join('/') || '-'}</td><td class="text-center">${(a1.correctKeys || []).join('/')}</td><td class="text-center">${a1.status}</td>
                  ${a2 ? `<td class="text-center">${a2.q}</td><td class="text-center">${(a2.selected || []).join('/') || '-'}</td><td class="text-center">${(a2.correctKeys || []).join('/')}</td><td class="text-center">${a2.status}</td>` : '<td></td><td></td><td></td><td></td>'}
                </tr>`;
              }
              return html;
            })()}
          </tbody>
        </table>
      </div>`;
    window.print();
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function escapeAttr(str) {
    return escapeHtml(str);
  }

  return {
    render,
    setTab,
    setFilter,
    viewEvidence,
    deleteResult,
    exportCSV,
    exportExcel,
    printSummaryReport,
    printIndividualSheet
  };
})();
