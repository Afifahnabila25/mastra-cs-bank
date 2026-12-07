import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { cariAkunByHp, tambahAkun, ubahStatusAkun, tambahIssue, catatBlokir, type Akun } from "../storage/data-store";
import {
  normalisasiNoHp,
  noHpValid,
  terkunci,
  catatGagal,
  resetGagal,
  hashIbuKandung,
  cocokIbuKandung,
  maskNoHp,
  PESAN_GAGAL,
  PESAN_TERKUNCI,
} from "../guardrails";

// Semua aturan keamanan ada di sini, di dalam kode tool, bukan di prompt.
// Jadi walaupun agent dibujuk lewat chat, tool tetap menolak kalau data verifikasi tidak cocok.

const PESAN_FORMAT_HP = "Format nomor HP belum sesuai. Minta nasabah menulis dengan format 08xxxxxxxxxx.";

// Bersihkan teks sebelum disimpan: buang baris baru, batasi panjang,
// cegah formula injection (=, +, -, @) kalau data diekspor ke Excel/Sheets.
function sel(teks: string, maks = 200): string {
  const s = teks.replace(/[\r\n]+/g, " ").trim().slice(0, maks);
  return /^[=+\-@]/.test(s) && s.length > 1 ? `'${s}` : s;
}

const rapiNama = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

const dataVerifikasi = z.object({
  nama: z.string().min(1).describe("Nama lengkap nasabah, persis seperti yang ditulis nasabah"),
  noHp: z.string().min(1).describe("Nomor HP nasabah"),
  namaIbuKandung: z.string().min(1).describe("Nama ibu kandung yang ditulis nasabah"),
});
type DataVerifikasi = z.infer<typeof dataVerifikasi>;

type HasilVerifikasi = { ok: true; akun: Akun; hp: string } | { ok: false; pesan: string };

// Verifikasi nama + nomor HP + nama ibu kandung.
// Balasan gagal selalu sama, entah nomornya terdaftar atau tidak, supaya tidak bisa dipakai menebak data.
async function verifikasi({ nama, noHp, namaIbuKandung }: DataVerifikasi): Promise<HasilVerifikasi> {
  if (!noHpValid(noHp)) return { ok: false, pesan: PESAN_FORMAT_HP };
  const hp = normalisasiNoHp(noHp);
  if (await terkunci(hp)) return { ok: false, pesan: PESAN_TERKUNCI };

  const akun = await cariAkunByHp(hp);
  const cocok =
    !!akun && rapiNama(akun.nama) === rapiNama(nama) && cocokIbuKandung(namaIbuKandung, akun.ibu_kandung_hash);
  if (!cocok) {
    await catatGagal(hp); // 3 kali gagal: nomor ini dikunci 15 menit
    return { ok: false, pesan: PESAN_GAGAL };
  }
  await resetGagal(hp);
  return { ok: true, akun: akun!, hp };
}

const hasilTool = z.object({
  berhasil: z.boolean(),
  pesan: z.string().describe("Ringkasan hasil untuk disampaikan ke nasabah"),
});

export const cekStatusAkun = createTool({
  id: "cek-status-akun",
  description:
    "Memverifikasi identitas nasabah lalu mengecek apakah akunnya aktif atau diblokir. Pakai untuk kendala gagal transfer, tidak bisa login, atau transaksi mencurigakan.",
  inputSchema: dataVerifikasi,
  outputSchema: hasilTool.extend({ status: z.enum(["aktif", "diblokir"]).optional() }),
  execute: async (input) => {
    const v = await verifikasi(input);
    if (!v.ok) return { berhasil: false, pesan: v.pesan };
    const status: "aktif" | "diblokir" = v.akun.status === "diblokir" ? "diblokir" : "aktif";
    return { berhasil: true, status, pesan: `Identitas terverifikasi. Status akun: ${status}.` };
  },
});

export const bukaBlokirAkun = createTool({
  id: "buka-blokir-akun",
  description:
    "Membuka blokir akun nasabah setelah identitasnya terverifikasi. Panggil HANYA setelah nasabah menyatakan setuju.",
  inputSchema: dataVerifikasi.extend({
    alasan: z.string().optional().describe("Konteks singkat, misalnya kendala yang dilaporkan"),
  }),
  outputSchema: hasilTool,
  execute: async (input) => {
    const v = await verifikasi(input);
    if (!v.ok) return { berhasil: false, pesan: v.pesan };
    if (v.akun.status !== "diblokir") {
      return { berhasil: false, pesan: "Akun tidak sedang diblokir, jadi tidak ada yang perlu dibuka." };
    }
    await ubahStatusAkun(v.akun.id_akun, "aktif");
    await catatBlokir({ idAkun: v.akun.id_akun, nama: sel(v.akun.nama, 100), alasan: sel(input.alasan ?? "-"), status: "dibuka" });
    return { berhasil: true, pesan: `Blokir akun atas nama ${v.akun.nama} (${maskNoHp(v.hp)}) sudah dibuka.` };
  },
});

export const blokirSementaraAkun = createTool({
  id: "blokir-sementara-akun",
  description:
    "Memblokir sementara akun nasabah demi keamanan, misalnya ada transaksi yang tidak dikenali. Panggil HANYA setelah nasabah menyatakan setuju.",
  inputSchema: dataVerifikasi.extend({ alasan: z.string().describe("Alasan pemblokiran") }),
  outputSchema: hasilTool,
  execute: async (input) => {
    const v = await verifikasi(input);
    if (!v.ok) return { berhasil: false, pesan: v.pesan };
    if (v.akun.status === "diblokir") return { berhasil: true, pesan: "Akun memang sudah dalam status diblokir." };
    await ubahStatusAkun(v.akun.id_akun, "diblokir");
    await catatBlokir({ idAkun: v.akun.id_akun, nama: sel(v.akun.nama, 100), alasan: sel(input.alasan), status: "diblokir" });
    return { berhasil: true, pesan: "Akun sudah diblokir sementara. Tidak ada transaksi baru yang bisa dilakukan." };
  },
});

export const buatTiketLaporan = createTool({
  id: "buat-tiket-laporan",
  description:
    "Mencatat laporan kendala nasabah dan menghasilkan nomor tiket. Tidak perlu verifikasi ibu kandung karena tidak membuka data akun.",
  inputSchema: z.object({
    nama: z.string().min(1),
    noHp: z.string().min(1),
    jenisKendala: z.enum(["gagal_transfer", "saldo_terpotong", "tidak_bisa_login", "transaksi_mencurigakan", "kartu", "lainnya"]),
    ringkasan: z.string().min(1).describe("Ringkasan kendala dalam satu kalimat"),
  }),
  outputSchema: hasilTool.extend({ idTiket: z.string().optional() }),
  execute: async ({ nama, noHp, jenisKendala, ringkasan }) => {
    if (!noHpValid(noHp)) return { berhasil: false, pesan: PESAN_FORMAT_HP };
    const idTiket = await tambahIssue({
      nama: sel(nama, 100),
      noHp: normalisasiNoHp(noHp),
      ringkasan: sel(ringkasan, 300),
      kategori: jenisKendala,
    });
    return { berhasil: true, idTiket, pesan: `Laporan tercatat dengan nomor tiket ${idTiket}.` };
  },
});

export const bukaRekeningBaru = createTool({
  id: "buka-rekening-baru",
  description:
    "Membuka rekening baru. Nama ibu kandung disimpan (dalam bentuk hash) untuk verifikasi di kemudian hari.",
  inputSchema: dataVerifikasi,
  outputSchema: hasilTool.extend({ idAkun: z.string().optional() }),
  execute: async ({ nama, noHp, namaIbuKandung }) => {
    if (!noHpValid(noHp)) return { berhasil: false, pesan: PESAN_FORMAT_HP };
    const hp = normalisasiNoHp(noHp);
    const idAkun = await tambahAkun(sel(nama, 100), hp, hashIbuKandung(namaIbuKandung));
    // Balasan sengaja umum kalau nomor sudah terdaftar, supaya tidak bisa dipakai mengecek nomor orang lain
    if (!idAkun) {
      return { berhasil: false, pesan: "Pendaftaran belum dapat diproses dengan data tersebut. Sarankan nasabah datang ke cabang." };
    }
    return { berhasil: true, idAkun, pesan: `Rekening atas nama ${nama} (${maskNoHp(hp)}) dibuat dengan ID ${idAkun}.` };
  },
});

export const csTools = { cekStatusAkun, bukaBlokirAkun, blokirSementaraAkun, buatTiketLaporan, bukaRekeningBaru };
