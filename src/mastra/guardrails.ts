import { z } from "zod";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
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
  .array(z.object({ peran: z.enum(["nasabah", "cs"]), teks: z.string().max(1000) }))
  .max(20);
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

// ---------- Nama ibu kandung (data verifikasi) ----------

// Disimpan sebagai hash scrypt + salt acak, jadi isi database yang bocor
// tidak langsung memperlihatkan nama ibu kandung nasabah.
export function rapikanNamaIbu(nama: string): string {
  return nama.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function hashIbuKandung(nama: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(rapikanNamaIbu(nama), salt, 32);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export function cocokIbuKandung(nama: string, tersimpan: string | null | undefined): boolean {
  const [saltHex, hashHex] = (tersimpan ?? "").split(":");
  if (!saltHex || !hashHex) return false;
  const dicoba = scryptSync(rapikanNamaIbu(nama), Buffer.from(saltHex, "hex"), 32);
  const asli = Buffer.from(hashHex, "hex");
  return asli.length === dicoba.length && timingSafeEqual(asli, dicoba);
}

// ---------- Masking untuk balasan ----------

export function maskNoHp(noHp: string): string {
  const n = normalisasiNoHp(noHp);
  return n.length <= 7 ? "****" : n.slice(0, 4) + "****" + n.slice(-3);
}
