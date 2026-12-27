/* =====================================================================
   js/db.js — Cloud Sync (Firebase Firestore v10 CDN) + Offline Queue + Local Cache
   ===================================================================== */

window.SA6DB = (() => {
  const COLLECTIONS = ['exams', 'templates', 'students', 'results'];

  let state = {
    exams: [],
    templates: [],
    students: [],
    results: []
  };

  let firebaseApp = null;
  let firestore = null;
  let fsOps = null;
  let unsubs = [];
  let mode = 'local'; // 'cloud' | 'local'
  let syncStatus = 'local'; // 'online' | 'syncing' | 'offline' | 'local'
  let statusListeners = [];
  let changeListeners = [];
  let isFlushing = false;

  function getDeviceId() {
    const key = window.SA6_CONFIG.storageKeys.deviceId;
    let id = localStorage.getItem(key);
    if (!id) {
      id = 'DEV-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      localStorage.setItem(key, id);
    }
    return id;
  }

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function emitStatus(newStatus, detail = '') {
    syncStatus = newStatus;
    const queueCount = getOfflineQueue().length;
    statusListeners.forEach((fn) => fn({ status: newStatus, mode, queueCount, detail }));
  }

  function emitChange(collection) {
    changeListeners.forEach((fn) => fn(collection, state[collection]));
  }

  function saveLocalCache() {
    try {
      localStorage.setItem(window.SA6_CONFIG.storageKeys.data, JSON.stringify(state));
    } catch (e) {
      console.warn('ไม่สามารถบันทึก Local Cache ได้:', e);
    }
  }

  function loadLocalCache() {
    try {
      const raw = localStorage.getItem(window.SA6_CONFIG.storageKeys.data);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      COLLECTIONS.forEach((c) => {
        state[c] = Array.isArray(parsed[c]) ? parsed[c] : [];
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  function getOfflineQueue() {
    try {
      const raw = localStorage.getItem(window.SA6_CONFIG.storageKeys.queue);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function setOfflineQueue(queue) {
    try {
      localStorage.setItem(window.SA6_CONFIG.storageKeys.queue, JSON.stringify(queue));
    } catch (e) {
      console.warn('บันทึก Offline Queue ไม่สำเร็จ:', e);
    }
  }

  function enqueueOp(op) {
    const queue = getOfflineQueue();
    // รวมคำสั่งซ้ำบนเอกสารเดียวกันเพื่อให้คิวกระชับ
    const idx = queue.findIndex((q) => q.collection === op.collection && q.docId === op.docId);
    if (idx >= 0) {
      queue[idx] = op;
    } else {
      queue.push(op);
    }
    setOfflineQueue(queue);
    emitStatus(navigator.onLine ? syncStatus : 'offline', `รอซิงก์ ${queue.length} รายการ`);
  }

  // สร้างข้อมูลตัวอย่างเริ่มต้นสำหรับโหมด Local Demo / First Run
  function buildSeedData() {
    const now = new Date().toISOString();
    const defaultTplId = 'tpl_sa6_a4_40';
    const defaultExamId = 'exam_sa6_round1';

    const defaultTemplate = {
      id: defaultTplId,
      name: 'แบบมาตรฐาน SA6 — A4 (40 ข้อ / 4 ตัวเลือก)',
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
      normalizedBubbles: null, // จะคำนวณอัตโนมัติใน designer.js
      updatedAt: now
    };

    const keyA = [
      'ก','ข','ค','ง','ก','ค','ข','ง','ก','ข',
      'ง','ค','ก','ข','ง','ค','ข','ก','ค','ง',
      'ก','ข','ค','ง','ข','ก','ง','ค','ข','ก',
      'ค','ง','ข','ก','ค','ข','ง','ก','ค','ข'
    ];
    const keyB = keyA.map((_, idx) => keyA[(idx + 5) % keyA.length]);

    const defaultExam = {
      id: defaultExamId,
      title: 'แบบทดสอบแข่งขันตอบปัญหาสังคมศึกษา รอบคัดเลือก',
      subject: 'สังคมศึกษา ศาสนา และวัฒนธรรม',
      gradeLevel: 'มัธยมศึกษาตอนปลาย (ม.4–ม.6)',
      setCount: 2,
      setLabels: ['A', 'B'],
      questionCount: 40,
      choiceCount: 4,
      choiceLabelType: 'thai',
      scoringRule: {
        pointsPerQuestion: 1,
        negativeMarking: false,
        negativePenalty: 0.25
      },
      answerKeys: {
        A: keyA.map((k, i) => ({ q: i + 1, keys: [k], weight: 1, type: 'normal' })),
        B: keyB.map((k, i) => ({ q: i + 1, keys: [k], weight: 1, type: 'normal' }))
      },
      templateId: defaultTplId,
      createdAt: now,
      updatedAt: now
    };

    const students = [
      { id: 'stu_001', studentId: '60001', fullName: 'นายภูมิพัฒน์ ศรีสุวรรณ', school: 'โรงเรียนสวนกุหลาบวิทยาลัย', room: 'ห้องสอบ 1', seatNo: '01', createdAt: now },
      { id: 'stu_002', studentId: '60002', fullName: 'นางสาวณัฐธิดา วัฒนากูล', school: 'โรงเรียนสตรีวิทยา', room: 'ห้องสอบ 1', seatNo: '02', createdAt: now },
      { id: 'stu_003', studentId: '60003', fullName: 'นายธนกฤต เจริญพงศ์', school: 'โรงเรียนสามเสนวิทยาลัย', room: 'ห้องสอบ 1', seatNo: '03', createdAt: now },
      { id: 'stu_004', studentId: '60004', fullName: 'นางสาวพิมพ์ชนก แสงทอง', school: 'โรงเรียนเตรียมอุดมศึกษา', room: 'ห้องสอบ 1', seatNo: '04', createdAt: now },
      { id: 'stu_005', studentId: '60005', fullName: 'นายกิตติพงศ์ ใจดี', school: 'โรงเรียนโยธินบูรณะ', room: 'ห้องสอบ 2', seatNo: '01', createdAt: now },
      { id: 'stu_006', studentId: '60006', fullName: 'นางสาวศศิวิมล บุญเรือง', school: 'โรงเรียนราชินีบน', room: 'ห้องสอบ 2', seatNo: '02', createdAt: now },
      { id: 'stu_007', studentId: '60007', fullName: 'นายปวริศร์ รัตนชัย', school: 'โรงเรียนเทพศิรินทร์', room: 'ห้องสอบ 2', seatNo: '03', createdAt: now },
      { id: 'stu_008', studentId: '60008', fullName: 'นางสาวอภิชญา พรมมา', school: 'โรงเรียนหอวัง', room: 'ห้องสอบ 2', seatNo: '04', createdAt: now }
    ];

    const scoreProfiles = [37, 34, 31, 38, 26, 29, 22, 33];
    const results = students.map((stu, sIdx) => {
      const targetCorrect = scoreProfiles[sIdx];
      const examSet = sIdx % 2 === 0 ? 'A' : 'B';
      const activeKey = defaultExam.answerKeys[examSet];
      const labels = ['ก', 'ข', 'ค', 'ง'];
      let correctCount = 0;
      let wrongCount = 0;
      let blankCount = 0;
      let multiCount = 0;

      const answers = activeKey.map((item, i) => {
        const shouldCorrect = ((i * 7 + sIdx * 3) % 40) < targetCorrect;
        let selected = [];
        let status = 'WRONG';
        if (sIdx === 6 && i === 38) {
          selected = [];
          status = 'BLANK';
          blankCount++;
        } else if (sIdx === 4 && i === 19) {
          selected = ['ก', 'ข'];
          status = 'MULTIPLE';
          multiCount++;
        } else if (shouldCorrect) {
          selected = [...item.keys];
          status = 'CORRECT';
          correctCount++;
        } else {
          const wrongLabel = labels.find((l) => !item.keys.includes(l)) || 'ก';
          selected = [wrongLabel];
          status = 'WRONG';
          wrongCount++;
        }
        return {
          q: item.q,
          selected,
          status,
          confidence: status === 'MULTIPLE' ? 0.42 : 0.92,
          correctKeys: item.keys
        };
      });

      const score = correctCount;
      const maxScore = 40;
      return {
        id: `res_demo_${sIdx + 1}`,
        examId: defaultExamId,
        studentId: stu.studentId,
        studentName: stu.fullName,
        school: stu.school,
        room: stu.room,
        examSet,
        answers,
        correctCount,
        wrongCount,
        blankCount,
        multiCount,
        score,
        maxScore,
        percentage: Number(((score / maxScore) * 100).toFixed(2)),
        lowConfidenceItems: multiCount > 0 ? [20] : [],
        thumbnailDataUrl: '',
        scannedByDevice: 'DEMO-SEED',
        editedManually: false,
        createdAt: new Date(Date.now() - (students.length - sIdx) * 300000).toISOString(),
        updatedAt: now
      };
    });

    return {
      exams: [defaultExam],
      templates: [defaultTemplate],
      students,
      results
    };
  }

  async function init() {
    const hasCache = loadLocalCache();
    if (!hasCache && !localStorage.getItem(window.SA6_CONFIG.storageKeys.seeded)) {
      state = buildSeedData();
      saveLocalCache();
      localStorage.setItem(window.SA6_CONFIG.storageKeys.seeded, '1');
    }

    // ติดตั้ง listener สถานะอินเทอร์เน็ต
    window.addEventListener('online', () => {
      if (mode === 'cloud') {
        emitStatus('syncing', 'กำลังซิงก์ข้อมูลที่ค้าง...');
        flushOfflineQueue();
      } else {
        emitStatus('local', 'โหมด Local Demo');
      }
    });
    window.addEventListener('offline', () => {
      emitStatus('offline', 'ออฟไลน์ — บันทึกลงคิวชั่วคราว');
    });

    if (!window.SA6_CONFIG.isFirebaseConfigured()) {
      mode = 'local';
      emitStatus('local', 'ยังไม่ได้ใส่ Firebase Config (Local Demo)');
      return { mode };
    }

    try {
      emitStatus('syncing', 'กำลังเชื่อมต่อ Cloud...');
      const [{ initializeApp }, fsModule] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js')
      ]);

      firebaseApp = initializeApp(window.SA6_CONFIG.firebase);
      firestore = fsModule.getFirestore(firebaseApp);
      fsOps = fsModule;
      mode = 'cloud';

      // Subscribe Real-time ทั้ง 4 Collections
      unsubs.forEach((u) => typeof u === 'function' && u());
      unsubs = [];

      COLLECTIONS.forEach((colName) => {
        const colRef = fsOps.collection(firestore, window.SA6_CONFIG.collections[colName] || colName);
        const unsub = fsOps.onSnapshot(
          colRef,
          (snapshot) => {
            const rows = [];
            snapshot.forEach((docSnap) => {
              rows.push({ id: docSnap.id, ...docSnap.data() });
            });
            state[colName] = rows;
            saveLocalCache();
            emitChange(colName);
            emitStatus(navigator.onLine ? 'online' : 'offline', 'ซิงก์เรียลไทม์แล้ว');
          },
          (err) => {
            console.warn(`Firestore listener error (${colName}):`, err);
            emitStatus('offline', 'เชื่อมต่อ Cloud ขัดข้อง');
          }
        );
        unsubs.push(unsub);
      });

      if (navigator.onLine) {
        await flushOfflineQueue();
        emitStatus('online', 'ออนไลน์/ซิงก์แล้ว');
      } else {
        emitStatus('offline', 'ออฟไลน์');
      }
      return { mode };
    } catch (err) {
      console.warn('ไม่สามารถเชื่อมต่อ Firebase ได้ สลับเป็นโหมด Local Demo:', err);
      mode = 'local';
      emitStatus('local', 'เชื่อมต่อ Firebase ไม่ได้ (Local Demo)');
      return { mode, error: err };
    }
  }

  async function flushOfflineQueue() {
    if (mode !== 'cloud' || !firestore || !navigator.onLine || isFlushing) return;
    const queue = getOfflineQueue();
    if (!queue.length) return;

    isFlushing = true;
    emitStatus('syncing', `กำลังอัปโหลด ${queue.length} รายการ...`);
    const remaining = [];

    for (const op of queue) {
      try {
        const colPath = window.SA6_CONFIG.collections[op.collection] || op.collection;
        const ref = fsOps.doc(firestore, colPath, op.docId);
        if (op.type === 'delete') {
          await fsOps.deleteDoc(ref);
        } else {
          await fsOps.setDoc(ref, op.data, { merge: true });
        }
      } catch (e) {
        console.warn('ส่งรายการใน Offline Queue ไม่สำเร็จ:', e);
        remaining.push(op);
      }
    }

    setOfflineQueue(remaining);
    isFlushing = false;
    emitStatus(
      remaining.length ? 'offline' : 'online',
      remaining.length ? `รอซิงก์ ${remaining.length} รายการ` : 'ซิงก์ครบทุกรายการแล้ว'
    );
  }

  function list(colName) {
    return Array.isArray(state[colName]) ? [...state[colName]] : [];
  }

  function getById(colName, id) {
    return (state[colName] || []).find((item) => item.id === id) || null;
  }

  async function upsert(colName, docData) {
    const now = new Date().toISOString();
    const id = docData.id || uid(colName.slice(0, 3));
    const record = {
      ...docData,
      id,
      updatedAt: now,
      createdAt: docData.createdAt || now
    };

    const arr = state[colName] || [];
    const idx = arr.findIndex((item) => item.id === id);
    if (idx >= 0) {
      arr[idx] = record;
    } else {
      arr.unshift(record);
    }
    state[colName] = arr;
    saveLocalCache();
    emitChange(colName);

    if (mode === 'cloud' && firestore) {
      if (!navigator.onLine) {
        enqueueOp({ type: 'set', collection: colName, docId: id, data: record });
        return record;
      }
      try {
        emitStatus('syncing', 'กำลังบันทึก...');
        const colPath = window.SA6_CONFIG.collections[colName] || colName;
        const ref = fsOps.doc(firestore, colPath, id);
        await fsOps.setDoc(ref, record, { merge: true });
        emitStatus('online', 'ซิงก์แล้ว');
      } catch (e) {
        console.warn('Firestore write failed, queued offline:', e);
        enqueueOp({ type: 'set', collection: colName, docId: id, data: record });
      }
    }
    return record;
  }

  async function remove(colName, docId) {
    state[colName] = (state[colName] || []).filter((item) => item.id !== docId);
    saveLocalCache();
    emitChange(colName);

    if (mode === 'cloud' && firestore) {
      if (!navigator.onLine) {
        enqueueOp({ type: 'delete', collection: colName, docId });
        return;
      }
      try {
        emitStatus('syncing', 'กำลังลบ...');
        const colPath = window.SA6_CONFIG.collections[colName] || colName;
        const ref = fsOps.doc(firestore, colPath, docId);
        await fsOps.deleteDoc(ref);
        emitStatus('online', 'ซิงก์แล้ว');
      } catch (e) {
        enqueueOp({ type: 'delete', collection: colName, docId });
      }
    }
  }

  function onStatusChange(fn) {
    statusListeners.push(fn);
    fn({ status: syncStatus, mode, queueCount: getOfflineQueue().length, detail: '' });
  }

  function onChange(fn) {
    changeListeners.push(fn);
  }

  function getStatus() {
    return { status: syncStatus, mode, queueCount: getOfflineQueue().length };
  }

  function resetDemoData() {
    state = buildSeedData();
    saveLocalCache();
    COLLECTIONS.forEach((c) => emitChange(c));
  }

  return {
    init,
    uid,
    getDeviceId,
    list,
    getById,
    upsert,
    remove,
    flushOfflineQueue,
    onStatusChange,
    onChange,
    getStatus,
    getOfflineQueue,
    resetDemoData
  };
})();
