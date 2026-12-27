/* =====================================================================
   js/config.js — ตั้งค่ากลางระบบ SA6 OMR และ Firebase Cloud Firestore
   =====================================================================
   วิธีเปิดใช้งาน Cloud Sync ข้ามเครื่องแบบ Real-time:
   1. สร้างโปรเจกต์ที่ https://console.firebase.google.com/
   2. เปิดใช้งาน Cloud Firestore Database (เลือกโหมดเริ่มต้นที่เหมาะสม)
   3. ไปที่ Project Settings -> Your apps -> Web (</>) แล้วคัดลอกค่า firebaseConfig มาวางแทนที่ด้านล่าง
   * หากยังไม่ได้ใส่ค่า ระบบจะทำงานในโหมด Local Demo (localStorage) โดยไม่เกิด Error
   ===================================================================== */

window.SA6_CONFIG = {
  appName: 'SA6 OMR',
  projectTitle: 'โครงการสังคมวิชาการครั้งที่ 6',
  projectTitleEn: 'Academic Society Project 6',
  department: 'สาขาวิชาสังคมศึกษา คณะครุศาสตร์ มหาวิทยาลัยราชภัฏสวนสุนันทา',
  logoPath: 'assets/logo.png',
  version: '1.0.0',

  // ค่า SHA-256 Hash ของ Username และ Password เริ่มต้น (SA62026 / SA62026)
  // * เพื่อความปลอดภัยระดับ Production สามารถเปลี่ยนเป็น Firebase Authentication ได้ (ดู README.md)
  auth: {
    defaultUsernameHash: 'ef5439340a5fa77f063547ecb479829f2470dece8136e5ae092c4b644907fa32',
    defaultPasswordHash: 'ef5439340a5fa77f063547ecb479829f2470dece8136e5ae092c4b644907fa32',
    displayUserLabel: 'SA62026 (คณะกรรมการโครงการฯ)',
    sessionKey: 'sa6_omr_session_v1'
  },

  // ตั้งค่า Firebase Firestore (วางค่าของคุณที่นี่เพื่อซิงก์ข้อมูลข้ามเครื่องแบบ Real-time)
  firebase: {
  apiKey: "AIzaSyDW3oNateJ-t627tNrl9hOuei-WxgxtL6A",
  authDomain: "academic-social-project.firebaseapp.com",
  projectId: "academic-social-project",
  storageBucket: "academic-social-project.firebasestorage.app",
  messagingSenderId: "794893063728",
  appId: "1:794893063728:web:2ea6d2008e51ca48777ff5"
  },

  // รายชื่อ Collections บน Firestore
  collections: {
    exams: 'exams',
    templates: 'templates',
    students: 'students',
    results: 'results'
  },

  // ชุดป้ายกำกับตัวเลือกมาตรฐาน
  choiceLabelSets: {
    thai: ['ก', 'ข', 'ค', 'ง', 'จ'],
    alpha: ['A', 'B', 'C', 'D', 'E'],
    number: ['1', '2', '3', '4', '5']
  },

  // ค่าเริ่มต้นของระบบสแกน OMR
  omr: {
    defaultFillThreshold: 0.36,     // ค่าความเข้มขั้นต่ำที่ถือว่าฝน
    relativeDeltaThreshold: 0.14,   // ส่วนต่างเทียบกับค่าเฉลี่ยของข้อเดียวกัน
    multiGapThreshold: 0.11,        // ส่วนต่างระหว่างอันดับ 1 กับ 2 ถ้าน้อยกว่านี้ถือว่าฝนซ้ำ
    lowConfidenceGap: 0.08,         // ระยะความมั่นใจต่ำสำหรับติดป้ายเตือน
    autoCaptureStableFrames: 5      // จำนวนเฟรมที่จับ 4 มุมนิ่งก่อนถ่ายอัตโนมัติ (~0.5 วินาที)
  },

  // คีย์สำหรับ Local Cache / Offline Queue
  storageKeys: {
    data: 'sa6_omr_data_v1',
    queue: 'sa6_omr_offline_queue_v1',
    seeded: 'sa6_omr_seeded_v1',
    deviceId: 'sa6_omr_device_id_v1'
  },

  // ตรวจสอบว่าตั้งค่า Firebase ครบหรือไม่
  isFirebaseConfigured() {
    const fb = this.firebase || {};
    return Boolean(fb.apiKey && fb.projectId && fb.appId && !fb.apiKey.includes('YOUR_'));
  }
};
