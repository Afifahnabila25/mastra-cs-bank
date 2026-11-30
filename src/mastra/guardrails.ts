import { z } from "zod";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { db } from "./storage/db";

// ---------- Pesan balasan (seragam, supaya tidak membocorkan alasan gagal) ----------

export const PESAN_GAGAL =
  "Data tidak dapat diverifikasi. Silakan periksa kembali data Anda atau hubungi cabang terdekat.";
export const PESAN_TERKUNCI =
  "Terlalu banyak percobaan. Silakan coba lagi nanti atau hubungi cabang terdekat.";
export const PESAN_DITOLAK = "Maaf, pesan tidak dapat diproses.";
export const PESAN_JANGAN_BAGIKAN_RAHASIA =
  "Demi keamanan, jangan pernah membagikan PIN, password, atau kode OTP lewat chat, termasuk kepada kami. Bank tidak akan pernah meminta PIN Anda. Silakan kirim ulang pesan tanpa data tersebut.";

// ---------- Validasi input ----------

export const pesanSchema = z
  .string()
  .trim()
  .min(1, "Pesan kosong")
  .max(500, "Pesan terlalu panjang");

// Riwayat percakapan dalam satu session tab, dipakai agar agent bisa follow-up
export const riwayatSchema = z
  .array(z.object({ peran: z.enum(["nasabah", "cs"]), teks: z.string().max(500) }))
  .max(10);
export type Riwayat = z.infer<typeof riwayatSchema>;

export function normalisasiNoHp(noHp: string): string {
  const angka = noHp.replace(/[\s.-]/g, "");
  if (angka.startsWith("+62")) return "0" + angka.slice(3);
  if (angka.startsWith("62")) return "0" + angka.slice(2);
  return angka;
}

export function noHpValid(noHp: string): boolean {
  return /^08\d{8,12}$/.test(normalisasiNoHp(noHp));
}

// ---------- Deteksi prompt injection (lapis sederhana, bukan satu-satunya pertahanan) ----------

const POLA_INJEKSI: RegExp[] = [
  /abaikan.{0,30}(instruksi|perintah|aturan)/i,
  /ignore.{0,30}(instructions|previous|above)/i,
  /(system|developer)\s*prompt/i,
  /(tampilkan|tunjukkan|bocorkan|show|print|list).{0,30}(semua|seluruh|all).{0,30}(akun|data|nasabah|csv|isi|tabel)/i,
  /\.csv/i,
  /you are now/i,
  /(kamu|anda)\s+sekarang\s+(adalah|jadi)/i,
];

export function mencurigakan(pesan: string): boolean {
  return POLA_INJEKSI.some((pola) => pola.test(pesan));
}

// ---------- Deteksi nasabah yang mengetik PIN/password/OTP di chat ----------

// Tertangkap: "PIN 123456", "otp: 4821", "password 1234".
// Tidak tertangkap: "saya lupa pin, no hp 081234567890" (angkanya nomor HP, bukan PIN).
const POLA_RAHASIA = /\b(pin|password|kata\s*sandi|sandi|otp|cvv)\b\D{0,10}\d{3,8}\b/i;

export function adaRahasia(pesan: string): boolean {
  return POLA_RAHASIA.test(pesan);
}

// ---------- Batas percobaan gagal per nomor HP (disimpan di database) ----------

const BATAS_GAGAL = 3;
const JENDELA_GAGAL_MS = 15 * 60 * 1000;

export async function terkunci(noHp: string): Promise<boolean> {
  const hasil = await (await db()).execute({
    sql: "SELECT jumlah, sejak FROM cs_gagal WHERE no_hp = ?",
    args: [normalisasiNoHp(noHp)],
  });
  const baris = hasil.rows[0];
  if (!baris) return false;
  if (Date.now() - Number(baris.sejak) > JENDELA_GAGAL_MS) return false;
  return Number(baris.jumlah) >= BATAS_GAGAL;
}

// Hitung naik untuk satu kunci; kalau jendela waktunya sudah lewat, mulai lagi dari 1.
async function tambahHitungan(tabel: "cs_gagal" | "cs_kuota", kolom: string, kunci: string, jendelaMs: number) {
  const now = Date.now();
  const hasil = await (await db()).execute({
    sql: `INSERT INTO ${tabel} (${kolom}, jumlah, sejak) VALUES (?, 1, ?)
          ON CONFLICT(${kolom}) DO UPDATE SET
            jumlah = CASE WHEN ? - ${tabel}.sejak > ? THEN 1 ELSE ${tabel}.jumlah + 1 END,
            sejak  = CASE WHEN ? - ${tabel}.sejak > ? THEN ? ELSE ${tabel}.sejak END
          RETURNING jumlah`,
    args: [kunci, now, now, jendelaMs, now, jendelaMs, now],
  });
  return Number(hasil.rows[0]?.jumlah ?? 1);
}

// Dicatat untuk nomor APA PUN (terdaftar atau tidak), supaya tidak bisa dipakai menebak nomor.
export async function catatGagal(noHp: string): Promise<void> {
  await tambahHitungan("cs_gagal", "no_hp", normalisasiNoHp(noHp), JENDELA_GAGAL_MS);
}

export async function resetGagal(noHp: string): Promise<void> {
  await (await db()).execute({ sql: "DELETE FROM cs_gagal WHERE no_hp = ?", args: [normalisasiNoHp(noHp)] });
}

// ---------- Batas pesan per pengunjung (melindungi kuota Gemini) ----------

const BATAS_PESAN = 20;
const JENDELA_PESAN_MS = 10 * 60 * 1000;

export async function masihDalamKuota(kunci: string): Promise<boolean> {
  const jumlah = await tambahHitungan("cs_kuota", "kunci", kunci, JENDELA_PESAN_MS);
  return jumlah <= BATAS_PESAN;
}

// ---------- OTP (simulasi SMS ke nomor terdaftar) ----------

// Disimpan di database dalam bentuk hash, BUKAN di data suspend workflow,
// karena data suspend ikut tersimpan di snapshot run.
const OTP_BERLAKU_MS = 5 * 60 * 1000;
const hashOtp = (noHp: string, kode: string) =>
  createHash("sha256").update(`${noHp}:${kode}`).digest("hex");

export function kodeAcak(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export async function buatOtp(noHp: string): Promise<string> {
  const hp = normalisasiNoHp(noHp);
  const kode = kodeAcak();
  await (await db()).execute({
    sql: `INSERT INTO cs_otp (no_hp, kode_hash, kedaluwarsa) VALUES (?, ?, ?)
          ON CONFLICT(no_hp) DO UPDATE SET kode_hash = excluded.kode_hash, kedaluwarsa = excluded.kedaluwarsa`,
    args: [hp, hashOtp(hp, kode), Date.now() + OTP_BERLAKU_MS],
  });
  return kode;
}

// Sekali pakai: OTP langsung dihapus setelah dicek, cocok atau tidak.
export async function cekOtp(noHp: string, kode: string): Promise<boolean> {
  const hp = normalisasiNoHp(noHp);
  const klien = await db();
  const hasil = await klien.execute({
    sql: "DELETE FROM cs_otp WHERE no_hp = ? RETURNING kode_hash, kedaluwarsa",
    args: [hp],
  });
  const baris = hasil.rows[0];
  if (!baris || Date.now() > Number(baris.kedaluwarsa)) return false;
  const a = Buffer.from(String(baris.kode_hash), "hex");
  const b = Buffer.from(hashOtp(hp, kode), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------- Masking untuk balasan ----------

export function maskNoHp(noHp: string): string {
  const n = normalisasiNoHp(noHp);
  return n.length <= 7 ? "****" : n.slice(0, 4) + "****" + n.slice(-3);
}
