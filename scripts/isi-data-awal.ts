// Memindahkan data contoh dari data/Akun.csv ke database (Turso atau file lokal).
// Jalankan sekali dari root project:  npx tsx --env-file=.env scripts/isi-data-awal.ts
import fs from "node:fs";
import path from "node:path";
import Papa from "papaparse";
import { db } from "../src/mastra/storage/db";
import { normalisasiNoHp } from "../src/mastra/guardrails";

const file = path.join(process.cwd(), "data", "Akun.csv");
const isi = fs.readFileSync(file, "utf8").replace(/\r\n?/g, "\n");
const { data } = Papa.parse<Record<string, string>>(isi, { header: true, skipEmptyLines: true });

async function main() {
const klien = await db();
let masuk = 0;
for (const baris of data) {
  const nama = baris.nama?.trim();
  const noHp = baris.no_hp?.trim();
  if (!baris.id_akun || !nama || !noHp) continue;
  const hasil = await klien.execute({
    sql: `INSERT INTO cs_akun (id_akun, nama, no_hp, status, dibuat_pada)
          VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    args: [
      baris.id_akun.trim(),
      nama,
      normalisasiNoHp(noHp),
      (baris.status ?? "aktif").trim(),
      (baris.dibuat_pada ?? new Date().toISOString()).trim(),
    ],
  });
  masuk += hasil.rowsAffected;
}

const total = await klien.execute("SELECT id_akun, nama, no_hp, status FROM cs_akun ORDER BY dibuat_pada");
console.log(`Selesai. ${masuk} akun baru dimasukkan. Isi tabel cs_akun sekarang:`);
console.table(total.rows);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
