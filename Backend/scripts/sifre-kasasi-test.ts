/**
 * Admin "Şifreler" kasası + developer geçici şifre kuralı (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K7, K10) saf mantık testi.
 * Veritabanına bağlanmaz. Çalıştırma (Backend klasöründe):
 *   node node_modules/tsx/dist/cli.mjs --test --test-reporter=tap scripts/sifre-kasasi-test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { bcryptOzetiMi, hmacOzetiMi, kasaAcikMi, kasaCoz, kasaSifrele } from "../src/utils/sifreKasasi.js";
import { sifrele as firmaDbSifrele } from "../src/utils/kripto.utils.js";
import { hashPassword } from "../src/utils/password.utils.js";
import { sifreDegisimiZorunlu } from "../src/utils/sifreZorunlulugu.js";
import { env } from "../src/config/env.config.js";

const A = "a".repeat(40);
const B = "b".repeat(40);

test("kasa: şifrele → çöz aynı şifreyi verir (Türkçe harf, boşluk, simge)", () => {
  for (const s of ["Likya2026", "Şifre ğüşıöç 123", "  boşluklu  ", "p@$$:w0rd:iki:nokta", "x"]) {
    assert.equal(kasaCoz(kasaSifrele(s, A), A), s);
  }
});

test("kasa: biçim k1:iv:etiket:veri, her seferinde farklı iv, düz şifre metinde görünmez", () => {
  const a = kasaSifrele("Likya2026", A);
  const b = kasaSifrele("Likya2026", A);
  assert.match(a, /^k1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
  assert.notEqual(a, b);
  assert.ok(!a.includes("Likya2026"));
  assert.ok(a.length < 1000, "SIFRE_ENC VARCHAR(1000) sığmalı");
  assert.ok(kasaSifrele("ş".repeat(72), A).length < 1000, "en uzun şifre (72 bayt sınırı) de sığmalı");
});

test("kasa: yanlış anahtar, bozulmuş veri, eksik parça ya da firma DB şifresi biçimi çözülmez (null)", () => {
  const k = kasaSifrele("Likya2026", A);
  assert.equal(kasaCoz(k, B), null);
  const p = k.split(":");
  const veri = Buffer.from(p[3], "base64");
  veri[0] ^= 1;
  assert.equal(kasaCoz([p[0], p[1], p[2], veri.toString("base64")].join(":"), A), null);
  assert.equal(kasaCoz(`${p[0]}:${p[1]}:${p[2]}`, A), null);
  assert.equal(kasaCoz("", A), null);
  assert.equal(kasaCoz(null, A), null);
  // kripto.utils (firma veritabanı şifreleri) "v1" biçimindedir: kasa onu tanımaz
  assert.equal(kasaCoz(firmaDbSifrele("Likya2026"), A), null);
});

test("kasa: anahtar yoksa kapalı (yazmaz, çözmez)", () => {
  assert.equal(kasaAcikMi(""), false);
  assert.equal(kasaAcikMi(A), true);
  assert.throws(() => kasaSifrele("x", ""));
  assert.equal(kasaCoz(kasaSifrele("x", A), ""), null);
});

test("firma DB şifre alanı: HMAC ve bcrypt özeti tanınır, eski düz şifre tanınmaz", async () => {
  for (const s of ["Likya2026", "123456", "Şifre ğüş", "a"]) {
    const h = await hashPassword(s);
    assert.equal(hmacOzetiMi(h), true, `HMAC özeti: ${h}`);
    assert.equal(bcryptOzetiMi(h), false);
  }
  const b = await bcrypt.hash("Likya2026", 4);
  assert.equal(bcryptOzetiMi(b), true);
  assert.equal(hmacOzetiMi(b), false);
  for (const duz of ["123456", "admin", "Likya2026", "ŞİFRE", "a".repeat(29), "abc def ghi jkl mno pqr stu vwx"]) {
    assert.equal(hmacOzetiMi(duz) || bcryptOzetiMi(duz), false, duz);
  }
});

test("developer (ORTAM=test) geçici şifre zorunluluğu yok; canlıda aynen", () => {
  const onceki = env.ORTAM;
  try {
    (env as any).ORTAM = "canli";
    assert.equal(sifreDegisimiZorunlu(true), true);
    assert.equal(sifreDegisimiZorunlu(false), false);
    assert.equal(sifreDegisimiZorunlu(null), false);
    (env as any).ORTAM = "test";
    assert.equal(sifreDegisimiZorunlu(true), false);
    assert.equal(sifreDegisimiZorunlu(false), false);
  } finally {
    (env as any).ORTAM = onceki;
  }
});
