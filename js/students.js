/* =====================================================================
   js/students.js — จัดการรายชื่อผู้เข้าสอบ นำเข้า Excel/CSV และจับคู่รหัสย้อนหลัง
   ===================================================================== */

window.SA6Students = (() => {
  let activeTab = 'roster'; // 'roster' | 'unmatched'
  let searchQuery = '';
  let schoolFilter = '';

  function render() {
    const container = document.getElementById('studentsPageContainer');
    if (!container) return;

    const students = window.SA6DB.list('students');
    const results = window.SA6DB.list('results');
    const studentIdSet = new Set(students.map((s) => s.studentId));
    const unmatched = results.filter((r) => !studentIdSet.has(r.studentId));
    const schools = [...new Set(students.map((s) => s.school).filter(Boolean))].sort();

    const filtered = students.filter((s) => {
      const q = searchQuery.toLowerCase();
      const matchQ = !q || [s.studentId, s.fullName, s.school, s.room].some((v) => String(v || '').toLowerCase().includes(q));
      const matchSchool = !schoolFilter || s.school === schoolFilter;
      return matchQ && matchSchool;
    });

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">ทะเบียนผู้เข้าสอบ (Student Roster)</h3>
            <p class="card-subtitle">ทั้งหมด ${students.length} คน ${unmatched.length ? `• มีกระดาษไม่พบรหัส ${unmatched.length} แผ่น` : ''}</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-sm btn-ghost" onclick="SA6Students.downloadSampleCSV()">ดาวน์โหลดไฟล์ตัวอย่าง CSV</button>
            <label class="btn btn-sm btn-outline" style="cursor:pointer;">
              นำเข้า Excel / CSV
              <input type="file" accept=".csv,.xlsx,.xls" class="hidden" onchange="SA6Students.importFile(event)">
            </label>
            <button class="btn btn-sm btn-primary" onclick="SA6Students.openStudentModal()">+ เพิ่มรายชื่อ</button>
          </div>
        </div>

        <div class="tabs">
          <button class="tab-btn ${activeTab === 'roster' ? 'active' : ''}" onclick="SA6Students.setTab('roster')">รายชื่อผู้เข้าสอบ (${students.length})</button>
          <button class="tab-btn ${activeTab === 'unmatched' ? 'active' : ''}" onclick="SA6Students.setTab('unmatched')">
            กระดาษไม่พบรหัส ${unmatched.length ? `<span class="badge badge-warn">${unmatched.length}</span>` : '(0)'}
          </button>
        </div>

        ${
          activeTab === 'roster'
            ? `
            <div class="form-row" style="margin-bottom:12px;">
              <input type="text" class="form-control" placeholder="ค้นหารหัสสอบ ชื่อ-สกุล หรือห้องสอบ..." value="${escapeAttr(searchQuery)}" oninput="SA6Students.onSearch(this.value)">
              <select class="form-control" onchange="SA6Students.onSchoolFilter(this.value)">
                <option value="">-- ทุกโรงเรียน --</option>
                ${schools.map(sc => `<option value="${escapeAttr(sc)}" ${sc === schoolFilter ? 'selected' : ''}>${escapeHtml(sc)}</option>`).join('')}
              </select>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>รหัสประจำตัวสอบ</th>
                    <th>ชื่อ-นามสกุล</th>
                    <th>โรงเรียน</th>
                    <th>ห้องสอบ</th>
                    <th class="text-center">เลขที่</th>
                    <th class="text-center">จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    filtered.length
                      ? filtered
                          .map(
                            (s) => `
                          <tr>
                            <td><strong>${escapeHtml(s.studentId)}</strong></td>
                            <td>${escapeHtml(s.fullName)}</td>
                            <td>${escapeHtml(s.school || '-')}</td>
                            <td>${escapeHtml(s.room || '-')}</td>
                            <td class="text-center">${escapeHtml(s.seatNo || '-')}</td>
                            <td class="text-center" style="white-space:nowrap;">
                              <button class="btn btn-sm btn-ghost" onclick="SA6Students.openStudentModal('${s.id}')">แก้ไข</button>
                              <button class="btn btn-sm btn-danger" onclick="SA6Students.deleteStudent('${s.id}')">ลบ</button>
                            </td>
                          </tr>`
                          )
                          .join('')
                      : `<tr><td colspan="6" class="text-center text-muted" style="padding:24px;">ไม่พบรายชื่อผู้เข้าสอบที่ค้นหา</td></tr>`
                  }
                </tbody>
              </table>
            </div>`
            : `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>รหัสที่อ่านได้</th>
                    <th>ชุด</th>
                    <th>คะแนน</th>
                    <th>เวลาตรวจ</th>
                    <th class="text-center">จับคู่ย้อนหลัง</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    unmatched.length
                      ? unmatched
                          .map(
                            (r) => `
                          <tr class="row-warn">
                            <td><strong>${escapeHtml(r.studentId)}</strong></td>
                            <td>${escapeHtml(r.examSet)}</td>
                            <td>${r.score}/${r.maxScore} (${r.percentage}%)</td>
                            <td>${new Date(r.createdAt).toLocaleString('th-TH')}</td>
                            <td class="text-center">
                              <button class="btn btn-sm btn-primary" onclick="SA6Scanner.openManualReviewModal('${r.id}')">ระบุรหัส/จับคู่</button>
                            </td>
                          </tr>`
                          )
                          .join('')
                      : `<tr><td colspan="5" class="text-center text-muted" style="padding:24px;">ไม่มีกระดาษที่ตกหล่น — จับคู่ครบทุกรายการแล้ว</td></tr>`
                  }
                </tbody>
              </table>
            </div>`
        }
      </div>`;
  }

  function setTab(tab) {
    activeTab = tab;
    render();
  }
  function onSearch(val) {
    searchQuery = val;
    render();
  }
  function onSchoolFilter(val) {
    schoolFilter = val;
    render();
  }

  function openStudentModal(editId = null) {
    const existing = editId ? window.SA6DB.getById('students', editId) : null;
    window.SA6UI.openModal({
      title: existing ? 'แก้ไขข้อมูลผู้เข้าสอบ' : 'เพิ่มรายชื่อผู้เข้าสอบ',
      body: `
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">รหัสประจำตัวสอบ *</label>
            <input type="text" class="form-control" id="stId" value="${escapeAttr(existing?.studentId || '')}" placeholder="เช่น 60009">
          </div>
          <div class="form-group">
            <label class="form-label">เลขที่นั่งสอบ</label>
            <input type="text" class="form-control" id="stSeat" value="${escapeAttr(existing?.seatNo || '')}" placeholder="เช่น 05">
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">ชื่อ-นามสกุล *</label>
          <input type="text" class="form-control" id="stName" value="${escapeAttr(existing?.fullName || '')}">
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">โรงเรียน</label>
            <input type="text" class="form-control" id="stSchool" value="${escapeAttr(existing?.school || '')}">
          </div>
          <div class="form-group">
            <label class="form-label">ห้องสอบ</label>
            <input type="text" class="form-control" id="stRoom" value="${escapeAttr(existing?.room || '')}">
          </div>
        </div>
      `,
      buttons: [
        { label: 'ยกเลิก', className: 'btn-ghost', onClick: () => window.SA6UI.closeModal() },
        {
          label: 'บันทึกข้อมูล',
          className: 'btn-primary',
          onClick: async () => {
            const studentId = document.getElementById('stId').value.trim();
            const fullName = document.getElementById('stName').value.trim();
            if (!studentId || !fullName) {
              window.SA6UI.toast('กรุณากรอกรหัสประจำตัวสอบและชื่อ-นามสกุล', 'warning');
              return;
            }
            const payload = {
              ...(existing || {}),
              studentId,
              fullName,
              school: document.getElementById('stSchool').value.trim(),
              room: document.getElementById('stRoom').value.trim(),
              seatNo: document.getElementById('stSeat').value.trim()
            };
            await window.SA6DB.upsert('students', payload);

            // อัปเดตชื่ออัตโนมัติให้ผลตรวจเดิมที่มีรหัสตรงกัน
            const matchedResults = window.SA6DB.list('results').filter((r) => r.studentId === studentId);
            for (const r of matchedResults) {
              await window.SA6DB.upsert('results', {
                ...r,
                studentName: fullName,
                school: payload.school || r.school,
                room: payload.room || r.room
              });
            }

            window.SA6UI.closeModal();
            window.SA6UI.toast('บันทึกรายชื่อผู้เข้าสอบเรียบร้อย', 'success');
            render();
          }
        }
      ]
    });
  }

  function deleteStudent(id) {
    const stu = window.SA6DB.getById('students', id);
    if (!stu) return;
    window.SA6UI.confirmModal({
      title: 'ยืนยันการลบรายชื่อ',
      message: `ต้องการลบ "${stu.fullName}" (${stu.studentId}) ออกจากทะเบียนใช่หรือไม่?`,
      confirmText: 'ลบรายชื่อ',
      confirmClass: 'btn-danger',
      onConfirm: async () => {
        await window.SA6DB.remove('students', id);
        window.SA6UI.toast('ลบรายชื่อเรียบร้อย', 'success');
        render();
      }
    });
  }

  function downloadSampleCSV() {
    const header = 'รหัสประจำตัวสอบ,ชื่อ-นามสกุล,โรงเรียน,ห้องสอบ,เลขที่นั่ง\n';
    const sample =
      '60101,นายตัวอย่าง ใจดี,โรงเรียนสาธิตสวนสุนันทา,ห้องสอบ 1,01\n' +
      '60102,นางสาวทดสอบ รักเรียน,โรงเรียนสาธิตสวนสุนันทา,ห้องสอบ 1,02\n';
    const blob = new Blob(['\uFEFF' + header + sample], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sample-students-SA6.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function importFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        let rows = [];
        if (window.XLSX) {
          const wb = window.XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
          const sheet = wb.Sheets[wb.SheetNames[0]];
          rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1 });
        } else {
          const text = new TextDecoder('utf-8').decode(e.target.result).replace(/^\uFEFF/, '');
          rows = text.split(/\r?\n/).map((line) => line.split(','));
        }

        let imported = 0;
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          if (!r || r.length < 2) continue;
          const sid = String(r[0] || '').trim();
          const name = String(r[1] || '').trim();
          // ข้ามแถวหัวตาราง
          if (!sid || !name || sid.includes('รหัส') || sid.toLowerCase() === 'studentid') continue;
          await window.SA6DB.upsert('students', {
            studentId: sid,
            fullName: name,
            school: String(r[2] || '').trim(),
            room: String(r[3] || '').trim(),
            seatNo: String(r[4] || '').trim()
          });
          imported++;
        }
        window.SA6UI.toast(`นำเข้ารายชื่อผู้เข้าสอบสำเร็จ ${imported} คน`, 'success');
        render();
      } catch (err) {
        console.error(err);
        window.SA6UI.toast('นำเข้าไฟล์ไม่สำเร็จ กรุณาตรวจสอบรูปแบบ UTF-8/Excel', 'error');
      }
      event.target.value = '';
    };
    reader.readAsArrayBuffer(file);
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
    onSearch,
    onSchoolFilter,
    openStudentModal,
    deleteStudent,
    downloadSampleCSV,
    importFile
  };
})();
