// Mengubah status akun untuk keperluan tes, misalnya membuat akun jadi "diblokir".
// Contoh:  npx tsx --env-file=.env scripts/ubah-status.ts 081234567890 diblokir
import { db } from "../src/mastra/storage/db";
import { normalisasiNoHp } from "../src/mastra/guardrails";

async function main() {
  const [noHp, status] = process.argv.slice(2);
  if (!noHp || !["aktif", "diblokir"].includes(status ?? "")) {
    console.log("Cara pakai: npx tsx --env-file=.env scripts/ubah-status.ts <no_hp> <aktif|diblokir>");
    process.exit(1);
  }

  const klien = await db();
  const hasil = await klien.execute({
    sql: "UPDATE cs_akun SET status = ? WHERE no_hp = ?",
    args: [status, normalisasiNoHp(noHp)],
  });
  if (hasil.rowsAffected === 0) {
    console.log("Nomor HP tidak ditemukan.");
    process.exit(1);
  }

  const akun = await klien.execute({
    sql: "SELECT id_akun, nama, no_hp, status FROM cs_akun WHERE no_hp = ?",
    args: [normalisasiNoHp(noHp)],
  });
  console.table(akun.rows);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});