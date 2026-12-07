import { createClient, type Client } from "@libsql/client";

// Satu database untuk semuanya: data nasabah (tabel cs_*) dan storage Mastra (tabel mastra_*).
// Di Vercel wajib pakai Turso, karena file lokal tidak tersimpan permanen di serverless.
export const DB_URL = process.env.TURSO_DATABASE_URL ?? "file:./mastra.db";
export const DB_TOKEN = process.env.TURSO_AUTH_TOKEN;

const SKEMA = [
  `CREATE TABLE IF NOT EXISTS cs_akun (
     id_akun TEXT PRIMARY KEY,
     nama TEXT NOT NULL,
     no_hp TEXT NOT NULL UNIQUE,
     status TEXT NOT NULL,
     dibuat_pada TEXT NOT NULL,
     ibu_kandung_hash TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS cs_issue (
     id_tiket TEXT PRIMARY KEY,
     nama_pelapor TEXT NOT NULL,
     no_hp TEXT NOT NULL,
     ringkasan TEXT NOT NULL,
     kategori TEXT NOT NULL,
     status TEXT NOT NULL,
     dibuat_pada TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS cs_blokir (
     id_permintaan TEXT PRIMARY KEY,
     id_akun TEXT NOT NULL,
     nama TEXT NOT NULL,
     alasan TEXT NOT NULL,
     status_proses TEXT NOT NULL,
     waktu TEXT NOT NULL
   )`,
  // Hitungan gagal verifikasi per nomor HP
  `CREATE TABLE IF NOT EXISTS cs_gagal (
     no_hp TEXT PRIMARY KEY,
     jumlah INTEGER NOT NULL,
     sejak INTEGER NOT NULL
   )`,
  // Batas jumlah pesan per pengunjung (per IP)
  `CREATE TABLE IF NOT EXISTS cs_kuota (
     kunci TEXT PRIMARY KEY,
     jumlah INTEGER NOT NULL,
     sejak INTEGER NOT NULL
   )`,
];

let siap: Promise<Client> | undefined;

// Dipanggil setiap kali butuh database. Tabel dibuat otomatis saat pertama kali dipakai.
export function db(): Promise<Client> {
  if (!siap) {
    siap = (async () => {
      const client = createClient({ url: DB_URL, authToken: DB_TOKEN });
      await client.batch(SKEMA, "write");
      // Database lama (sebelum ada verifikasi ibu kandung) belum punya kolom ini
      try {
        await client.execute("ALTER TABLE cs_akun ADD COLUMN ibu_kandung_hash TEXT");
      } catch {
        // kolom sudah ada
      }
      return client;
    })().catch((err) => {
      siap = undefined; // supaya permintaan berikutnya mencoba lagi
      throw err;
    });
  }
  return siap;
}
