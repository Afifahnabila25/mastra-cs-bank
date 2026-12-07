import { randomInt } from "node:crypto";
import { db } from "./db";

// Lapisan data nasabah. Workflow hanya memanggil fungsi di file ini,
// jadi kalau nanti pindah ke Google Sheets, cukup file ini yang diganti.

export type Akun = {
  id_akun: string;
  nama: string;
  no_hp: string;
  status: string;
  dibuat_pada: string;
  ibu_kandung_hash: string | null;
};

export function buatId(prefix: string): string {
  const acak = randomInt(0, 36 ** 3).toString(36).padStart(3, "0");
  return `${prefix}-${Date.now().toString(36)}${acak}`.toUpperCase();
}

const sekarang = () => new Date().toISOString();

export async function cariAkunByHp(noHp: string): Promise<Akun | undefined> {
  const hasil = await (await db()).execute({
    sql: "SELECT id_akun, nama, no_hp, status, dibuat_pada, ibu_kandung_hash FROM cs_akun WHERE no_hp = ?",
    args: [noHp],
  });
  const baris = hasil.rows[0];
  if (!baris) return undefined;
  return {
    id_akun: String(baris.id_akun),
    nama: String(baris.nama),
    no_hp: String(baris.no_hp),
    status: String(baris.status),
    dibuat_pada: String(baris.dibuat_pada),
    ibu_kandung_hash: baris.ibu_kandung_hash == null ? null : String(baris.ibu_kandung_hash),
  };
}

// Mengembalikan id akun baru, atau null kalau nomor HP sudah terdaftar
export async function tambahAkun(nama: string, noHp: string, ibuKandungHash: string): Promise<string | null> {
  const id = buatId("AKN");
  const hasil = await (await db()).execute({
    sql: `INSERT INTO cs_akun (id_akun, nama, no_hp, status, dibuat_pada, ibu_kandung_hash)
          VALUES (?, ?, ?, 'aktif', ?, ?) ON CONFLICT(no_hp) DO NOTHING`,
    args: [id, nama, noHp, sekarang(), ibuKandungHash],
  });
  return hasil.rowsAffected === 1 ? id : null;
}

export async function ubahStatusAkun(idAkun: string, status: string): Promise<void> {
  await (await db()).execute({
    sql: "UPDATE cs_akun SET status = ? WHERE id_akun = ?",
    args: [status, idAkun],
  });
}

export async function tambahIssue(data: {
  nama: string;
  noHp: string;
  ringkasan: string;
  kategori: string;
}): Promise<string> {
  const id = buatId("TKT");
  await (await db()).execute({
    sql: `INSERT INTO cs_issue (id_tiket, nama_pelapor, no_hp, ringkasan, kategori, status, dibuat_pada)
          VALUES (?, ?, ?, ?, ?, 'baru', ?)`,
    args: [id, data.nama, data.noHp, data.ringkasan, data.kategori, sekarang()],
  });
  return id;
}

export async function catatBlokir(data: {
  idAkun: string;
  nama: string;
  alasan: string;
  status: string;
}): Promise<void> {
  await (await db()).execute({
    sql: `INSERT INTO cs_blokir (id_permintaan, id_akun, nama, alasan, status_proses, waktu)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [buatId("BLK"), data.idAkun, data.nama, data.alasan, data.status, sekarang()],
  });
}
