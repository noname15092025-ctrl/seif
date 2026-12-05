"use strict";
/* XChaCha20-Poly1305 (RFC 8439 + draft-irtf-cfrg-xchacha) — второй слой шифрования хранилища.
   Без зависимостей; самопроверка по эталонным векторам RFC 8439 §2.8.2 и draft-xchacha §A.3.1. */
(() => {
  const rotl = (v, c) => (v << c) | (v >>> (32 - c));
  function qr(s, a, b, c, d) {
    s[a] = (s[a] + s[b]) | 0; s[d] = rotl(s[d] ^ s[a], 16);
    s[c] = (s[c] + s[d]) | 0; s[b] = rotl(s[b] ^ s[c], 12);
    s[a] = (s[a] + s[b]) | 0; s[d] = rotl(s[d] ^ s[a], 8);
    s[c] = (s[c] + s[d]) | 0; s[b] = rotl(s[b] ^ s[c], 7);
  }
  function rounds(s) {
    for (let i = 0; i < 10; i++) {
      qr(s, 0, 4, 8, 12); qr(s, 1, 5, 9, 13); qr(s, 2, 6, 10, 14); qr(s, 3, 7, 11, 15);
      qr(s, 0, 5, 10, 15); qr(s, 1, 6, 11, 12); qr(s, 2, 7, 8, 13); qr(s, 3, 4, 9, 14);
    }
  }
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
  function initState(key, n0, n1, n2, ctr) {
    const s = new Uint32Array(16);
    s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
    for (let i = 0; i < 8; i++) s[4 + i] = u32(key, i * 4);
    s[12] = ctr; s[13] = n0; s[14] = n1; s[15] = n2;
    return s;
  }
  function block(key, nonce12, ctr) {
    const s0 = initState(key, u32(nonce12, 0), u32(nonce12, 4), u32(nonce12, 8), ctr), s = s0.slice();
    rounds(s);
    const out = new Uint8Array(64);
    for (let i = 0; i < 16; i++) put32(out, i * 4, (s[i] + s0[i]) | 0);
    return out;
  }
  function chacha20Xor(key, nonce12, ctr, data) {
    const out = new Uint8Array(data.length);
    for (let off = 0; off < data.length; off += 64, ctr++) {
      const ks = block(key, nonce12, ctr), n = Math.min(64, data.length - off);
      for (let i = 0; i < n; i++) out[off + i] = data[off + i] ^ ks[i];
    }
    return out;
  }
  function hchacha20(key, n16) {
    const s = new Uint32Array(16);
    s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
    for (let i = 0; i < 8; i++) s[4 + i] = u32(key, i * 4);
    for (let i = 0; i < 4; i++) s[12 + i] = u32(n16, i * 4);
    rounds(s);
    const out = new Uint8Array(32);
    for (let i = 0; i < 4; i++) { put32(out, i * 4, s[i]); put32(out, 16 + i * 4, s[12 + i]); }
    return out;
  }
  // Poly1305 на BigInt (данные хранилища небольшие — скорости хватает)
  const P = (1n << 130n) - 5n;
  const leBig = (b, o, n) => { let v = 0n; for (let i = n - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[o + i]); return v; };
  function poly1305(key32, msg) {
    const r = leBig(key32, 0, 16) & 0x0ffffffc0ffffffc0ffffffc0fffffffn, s = leBig(key32, 16, 16);
    let acc = 0n;
    for (let off = 0; off < msg.length; off += 16) {
      const n = Math.min(16, msg.length - off);
      acc = ((acc + (leBig(msg, off, n) | (1n << BigInt(8 * n)))) * r) % P;
    }
    acc = (acc + s) & ((1n << 128n) - 1n);
    const tag = new Uint8Array(16);
    for (let i = 0; i < 16; i++) { tag[i] = Number(acc & 255n); acc >>= 8n; }
    return tag;
  }
  const pad16 = n => (16 - (n % 16)) % 16;
  function macData(aad, ct) {
    const m = new Uint8Array(aad.length + pad16(aad.length) + ct.length + pad16(ct.length) + 16);
    m.set(aad, 0); const o = aad.length + pad16(aad.length); m.set(ct, o);
    const l = o + ct.length + pad16(ct.length);
    put32(m, l, aad.length); put32(m, l + 8, ct.length);
    return m;
  }
  function aeadSeal(key, nonce12, pt, aad) {
    const pk = block(key, nonce12, 0).subarray(0, 32), ct = chacha20Xor(key, nonce12, 1, pt), tag = poly1305(pk, macData(aad, ct));
    const out = new Uint8Array(ct.length + 16); out.set(ct); out.set(tag, ct.length); return out;
  }
  function aeadOpen(key, nonce12, box, aad) {
    if (box.length < 16) throw new Error("xchacha: short");
    const ct = box.subarray(0, box.length - 16), tag = box.subarray(box.length - 16);
    const want = poly1305(block(key, nonce12, 0).subarray(0, 32), macData(aad, ct));
    let d = 0; for (let i = 0; i < 16; i++) d |= want[i] ^ tag[i];
    if (d) throw new Error("xchacha: auth failed");
    return chacha20Xor(key, nonce12, 1, ct);
  }
  const xNonce = n24 => { const n = new Uint8Array(12); n.set(n24.subarray(16, 24), 4); return n; };
  const seal = (key, n24, pt, aad = new Uint8Array(0)) => aeadSeal(hchacha20(key, n24.subarray(0, 16)), xNonce(n24), pt, aad);
  const open = (key, n24, box, aad = new Uint8Array(0)) => aeadOpen(hchacha20(key, n24.subarray(0, 16)), xNonce(n24), box, aad);

  const hex = s => Uint8Array.from(s.match(/../g), h => parseInt(h, 16));
  const toHex = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  function selfTest() {
    try {
      const pt = new TextEncoder().encode("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.");
      const key = hex("808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f"), aad = hex("50515253c0c1c2c3c4c5c6c7");
      const a = aeadSeal(key, hex("070000004041424344454647"), pt, aad);
      if (toHex(a.subarray(a.length - 16)) !== "1ae10b594f09e26a7e902ecbd0600691") return false;
      if (toHex(a.subarray(0, 8)) !== "d31a8d34648e60db") return false;
      const n24 = hex("404142434445464748494a4b4c4d4e4f5051525354555657"), x = seal(key, n24, pt, aad);
      if (toHex(x.subarray(x.length - 16)) !== "c0875924c1c7987947deafd8780acf49") return false;
      if (toHex(open(key, n24, x, aad)) !== toHex(pt)) return false;
      x[0] ^= 1; try { open(key, n24, x, aad); return false; } catch {}
      return true;
    } catch { return false; }
  }
  self.XChaCha = { seal, open, selfTest };
})();
