/* =====================================================================
   js/auth.js — ระบบเข้าสู่ระบบ (SA62026 / SA62026) และจัดการ Session
   ===================================================================== */

window.SA6Auth = (() => {
  const cfg = () => window.SA6_CONFIG.auth;

  async function sha256Hex(text) {
    const value = String(text || '');
    if (window.crypto && window.crypto.subtle) {
      try {
        const encoder = new TextEncoder();
        const data = encoder.encode(value);
        const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(hashBuffer))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      } catch (e) {
        // Fallback ด้านล่าง
      }
    }
    return fallbackSha256(value);
  }

  // Fallback สำหรับสภาพแวดล้อมที่เบราว์เซอร์ปิด Web Crypto (เช่น HTTP ที่ไม่ใช่ localhost)
  function fallbackSha256(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const maxWord = Math.pow(2, 32);
    const lengthProperty = 'length';
    let i, j;
    let result = '';
    const words = [];
    const asciiBitLength = ascii[lengthProperty] * 8;
    let hash = (fallbackSha256.h = fallbackSha256.h || []);
    const k = (fallbackSha256.k = fallbackSha256.k || []);
    let primeCounter = k[lengthProperty];
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while ((ascii[lengthProperty] % 64) - 56) ascii += '\x00';
    for (i = 0; i < ascii[lengthProperty]; i++) {
      j = ascii.charCodeAt(i);
      if (j >> 8) return '';
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words[lengthProperty]] = (asciiBitLength / maxWord) | 0;
    words[words[lengthProperty]] = asciiBitLength;
    for (j = 0; j < words[lengthProperty]; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? 0 : '') + b.toString(16);
      }
    }
    return result;
  }

  function getSession() {
    const key = cfg().sessionKey;
    try {
      const raw = localStorage.getItem(key) || sessionStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.authenticated || !parsed.username) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function isAuthenticated() {
    return Boolean(getSession());
  }

  async function login(username, password, rememberMe = false) {
    const cleanUser = String(username || '').trim();
    const cleanPass = String(password || '');
    if (!cleanUser || !cleanPass) {
      return { ok: false, message: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบถ้วน' };
    }

    const [userHash, passHash] = await Promise.all([
      sha256Hex(cleanUser),
      sha256Hex(cleanPass)
    ]);

    const ok =
      userHash === cfg().defaultUsernameHash &&
      passHash === cfg().defaultPasswordHash;

    if (!ok) {
      return { ok: false, message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง' };
    }

    const session = {
      authenticated: true,
      username: cleanUser,
      displayName: cfg().displayUserLabel,
      loggedInAt: new Date().toISOString(),
      rememberMe: Boolean(rememberMe)
    };

    const key = cfg().sessionKey;
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
    if (rememberMe) {
      localStorage.setItem(key, JSON.stringify(session));
    } else {
      sessionStorage.setItem(key, JSON.stringify(session));
    }

    return { ok: true, session };
  }

  function logout() {
    const key = cfg().sessionKey;
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }

  return {
    sha256Hex,
    getSession,
    isAuthenticated,
    login,
    logout
  };
})();
