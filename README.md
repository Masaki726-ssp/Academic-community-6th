# ระบบตรวจทานและสแกนกระดาษคำตอบ OMR — โครงการสังคมวิชาการครั้งที่ 6 (SA6 OMR)

เว็บแอปพลิเคชันแบบ PWA สำหรับออกแบบกระดาษคำตอบ สแกนตรวจด้วยกล้องมือถือ/อัปโหลดภาพ (OMR ด้วย OpenCV.js + jsQR) และวิเคราะห์ข้อสอบสำหรับ **โครงการสังคมวิชาการครั้งที่ 6 (Academic Society Project 6)** สาขาวิชาสังคมศึกษา คณะครุศาสตร์ มหาวิทยาลัยราชภัฏสวนสุนันทา

## โครงสร้างไฟล์

```text
omr-social-academic-6/
├── index.html
├── manifest.json
├── sw.js
├── README.md
├── assets/
│   └── logo.png          (ไฟล์โลโก้โครงการสังคมวิชาการครั้งที่ 6 — แนบมาให้เรียบร้อยแล้ว)
├── css/
│   └── styles.css        (ธีมแดงเลือดหมู-เหลืองทอง + @media print)
└── js/
    ├── config.js         (ตั้งค่า Firebase Config และค่าเริ่มต้นของระบบ)
    ├── auth.js           (ระบบ Login SA62026 / SA62026 แบบ SHA-256 Hash)
    ├── db.js             (Cloud Sync Firestore + Offline Queue + Local Demo Fallback)
    ├── exams.js          (จัดการชุดข้อสอบ เฉลย Smart Paste และการให้คะแนน)
    ├── designer.js       (ออกแบบกระดาษคำตอบ PDF/Print + QR Code + พิกัด Normalized)
    ├── omr-engine.js     (อัลกอริทึม OpenCV.js 4 Corner Markers + Homography + Relative Threshold)
    ├── scanner.js        (กล้องสด Auto-Capture เสียง Beep สั่น และ Overlay)
    ├── students.js       (จัดการรายชื่อผู้เข้าสอบ นำเข้า Excel/CSV และจับคู่รหัสย้อนหลัง)
    ├── reports.js        (สถิติ วิเคราะห์ข้อสอบ Item Analysis และส่งออก Excel/CSV/PDF)
    └── app.js            (Router หน้าเว็บ, State Management, Modal, Toast)
```

## บัญชีเข้าสู่ระบบเริ่มต้น

- **Username:** `SA62026`
- **Password:** `SA62026`

> หมายเหตุด้านความปลอดภัย: ระบบเริ่มต้นตรวจสอบรหัสผ่านด้วย SHA-256 Hash ฝั่ง Client (`js/auth.js`) เพื่อสะดวกต่อการนำไปโฮสต์บน GitHub Pages หากต้องการความปลอดภัยระดับสูงในอนาคต แนะนำให้เปิดใช้ **Firebase Authentication** และตั้งค่า **Firestore Security Rules** ร่วมด้วย

## การติดตั้งและเปิดใช้งานบน GitHub Pages

1. หากต้องการเปลี่ยนโลโก้ ให้นำไฟล์ภาพใหม่มาวางทับที่ `assets/logo.png`
2. สร้าง Repository ใหม่บน GitHub แล้วอัปโหลดไฟล์ทั้งหมดในโฟลเดอร์ `omr-social-academic-6/` ขึ้นไปยัง Branch `main`
3. ไปที่ **Settings → Pages → Build and deployment** เลือก Source เป็น `Deploy from a branch` และ Branch `main` / `(root)`
4. กด Save แล้วเปิดใช้งานผ่านลิงก์ GitHub Pages (รองรับ HTTPS ซึ่งจำเป็นสำหรับการใช้กล้องสด `getUserMedia` และติดตั้งเป็น PWA)

## การเปิดใช้ Cloud Sync ข้ามทุกเครื่อง (Firebase Firestore)

หากยังไม่ใส่ค่า Firebase ระบบจะทำงานในโหมด **Local Demo** (บันทึกในเบราว์เซอร์) โดยอัตโนมัติ หากต้องการให้มือถือ แท็บเล็ต และคอมพิวเตอร์ทุกเครื่องซิงก์ข้อมูลตรงกันแบบ Real-time:

1. สร้างโปรเจกต์ที่ [Firebase Console](https://console.firebase.google.com/)
2. เปิดใช้งาน **Cloud Firestore Database**
3. ไปที่ **Project Settings → General → Your apps → Web (`</>`)** แล้วคัดลอกค่า `firebaseConfig`
4. เปิดไฟล์ `js/config.js` แล้ววางค่าลงใน `firebase: { apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId }`
5. อัปโหลดไฟล์ `js/config.js` ขึ้น GitHub อีกครั้ง แถบสถานะด้านบนจะเปลี่ยนเป็นสีเขียว **"ออนไลน์/ซิงก์แล้ว"**
