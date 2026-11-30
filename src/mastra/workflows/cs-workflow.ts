import { createWorkflow, createStep } from "@mastra/core/workflows";
import { z } from "zod";
import { agenKlasifikasi } from "../agents/agen-klasifikasi";
import { klasifikasiSchema } from "../schemas/layanan";
import { cariAkunByHp, tambahAkun, ubahStatusAkun, tambahIssue, catatBlokir } from "../storage/data-store";
import {
  pesanSchema,
  riwayatSchema,
  type Riwayat,
  mencurigakan,
  adaRahasia,
  normalisasiNoHp,
  noHpValid,
  terkunci,
  catatGagal,
  resetGagal,
  buatOtp,
  cekOtp,
  kodeAcak,
  maskNoHp,
  PESAN_GAGAL,
  PESAN_TERKUNCI,
  PESAN_DITOLAK,
  PESAN_JANGAN_BAGIKAN_RAHASIA,
} from "../guardrails";

// Mode demo: kode OTP ikut ditampilkan di chat karena belum ada SMS sungguhan.
const MODE_DEMO_OTP = process.env.DEMO_TAMPILKAN_OTP === "true";

const inputWorkflow = z.object({
  pesan: pesanSchema,
  riwayat: riwayatSchema.optional(),
});

const hasilKlasifikasi = klasifikasiSchema.extend({
  pesan: z.string(),
  alasanTolak: z.enum(["injeksi", "rahasia"]).optional(), // diisi kalau pesan diblokir guardrail
});
type Klasifikasi = z.infer<typeof hasilKlasifikasi>;

// selesai = true artinya permintaan sudah tuntas, jadi riwayat percakapan boleh dimulai ulang
const hasilLayanan = z.object({ balasan: z.string(), selesai: z.boolean() });

const AMBANG_KEYAKINAN = 0.6;
const PESAN_FORMAT_HP = "Format nomor HP belum sesuai. Mohon tulis dengan format 08xxxxxxxxxx.";

const NAMA_FIELD = {
  nama: "nama lengkap",
  noHp: "nomor HP",
  ringkasanMasalah: "penjelasan singkat masalahnya",
} as const;
type Wajib = keyof typeof NAMA_FIELD;

const TUJUAN = {
  terima_issue: "mencatat laporan Anda",
  buka_rekening_baru: "membuka rekening baru",
  buka_blokir: "membuka blokir akun Anda",
} as const;

const MAKSUD = {
  terima_issue: "melaporkan masalah",
  buka_rekening_baru: "membuka rekening baru",
  buka_blokir: "membuka blokir akun",
} as const;

function gabung(daftar: string[]): string {
  if (daftar.length <= 1) return daftar.join("");
  return daftar.slice(0, -1).join(", ") + " dan " + daftar[daftar.length - 1];
}

// Follow-up: tanyakan hanya data yang belum ada
function mintaLengkapi(
  layanan: keyof typeof TUJUAN,
  data: Klasifikasi["data"],
  wajib: Wajib[],
): string | null {
  const kurang = wajib.filter((k) => !data[k]).map((k) => NAMA_FIELD[k]);
  if (kurang.length === 0) return null;
  const sapaan = data.nama ? `Baik, ${data.nama}. ` : "Baik. ";
  return `${sapaan}Untuk ${TUJUAN[layanan]}, boleh sebutkan ${gabung(kurang)}?`;
}

const bisaDiproses = (d: Klasifikasi) =>
  !d.alasanTolak && d.layanan !== "di_luar_layanan" && d.keyakinan >= AMBANG_KEYAKINAN;

// Bersihkan teks dari nasabah sebelum disimpan: buang baris baru, batasi panjang,
// dan cegah formula injection (=, +, -, @) kalau data diekspor ke Excel/Sheets.
function sel(teks: string, maks = 200): string {
  const s = teks.replace(/[\r\n]+/g, " ").trim().slice(0, maks);
  return /^[=+\-@]/.test(s) && s.length > 1 ? `'${s}` : s;
}

const rapiNama = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

// Susun riwayat + pesan terbaru jadi satu prompt untuk agent.
// Pesan riwayat yang berisi PIN/OTP, pola injeksi, atau kode 6 digit dibuang dulu.
function susunPrompt(pesan: string, riwayat: Riwayat = []): string {
  const aman = riwayat.filter(
    (m) => !adaRahasia(m.teks) && !mencurigakan(m.teks) && !/^\s*\d{6}\s*$/.test(m.teks),
  );
  if (aman.length === 0) return pesan;
  const baris = aman.map((m) => `${m.peran === "nasabah" ? "Nasabah" : "CS"}: ${m.teks}`);
  return `Riwayat percakapan (paling lama di atas):\n${baris.join("\n")}\n\nPesan terbaru nasabah:\n${pesan}`;
}

// --- Step 1: guardrail input + klasifikasi ---
const klasifikasi = createStep({
  id: "klasifikasi",
  inputSchema: inputWorkflow,
  outputSchema: hasilKlasifikasi,
  execute: async ({ inputData }) => {
    const { pesan, riwayat } = inputData;

    const tolak = (alasanTolak: "injeksi" | "rahasia") => ({
      layanan: "di_luar_layanan" as const,
      keyakinan: 0,
      alasan: `Ditolak guardrail: ${alasanTolak}`,
      data: {},
      pesan: alasanTolak === "rahasia" ? "[DISENSOR]" : pesan,
      alasanTolak,
    });

    // Pesan berisi PIN/OTP/password tidak diteruskan ke LLM, dan nasabah diingatkan
    if (adaRahasia(pesan)) return tolak("rahasia");
    // Pesan yang mencoba memanipulasi agent tidak diteruskan ke LLM
    if (mencurigakan(pesan)) return tolak("injeksi");

    const respons = await agenKlasifikasi.generate(susunPrompt(pesan, riwayat), {
      structuredOutput: { schema: klasifikasiSchema },
    });
    return { ...respons.object, pesan, alasanTolak: undefined };
  },
});

// --- Cabang A: terima issue ---
const terimaIssue = createStep({
  id: "terimaIssue",
  inputSchema: hasilKlasifikasi,
  outputSchema: hasilLayanan,
  execute: async ({ inputData }) => {
    const { nama, noHp, ringkasanMasalah, kategori } = inputData.data;
    const tanya = mintaLengkapi("terima_issue", inputData.data, ["nama", "noHp", "ringkasanMasalah"]);
    if (tanya) return { balasan: tanya, selesai: false };
    if (!noHpValid(noHp!)) return { balasan: PESAN_FORMAT_HP, selesai: false };

    const id = await tambahIssue({
      nama: sel(nama!, 100),
      noHp: normalisasiNoHp(noHp!),
      ringkasan: sel(ringkasanMasalah!, 300),
      kategori: kategori ?? "lainnya",
    });
    return {
      balasan: `Terima kasih ${nama}, laporan Anda sudah tercatat dengan nomor tiket ${id}. Tim kami akan menindaklanjutinya.`,
      selesai: true,
    };
  },
});

// --- Cabang B: buka rekening baru ---
const bukaRekening = createStep({
  id: "bukaRekening",
  inputSchema: hasilKlasifikasi,
  outputSchema: hasilLayanan,
  execute: async ({ inputData }) => {
    const { nama, noHp } = inputData.data;
    const tanya = mintaLengkapi("buka_rekening_baru", inputData.data, ["nama", "noHp"]);
    if (tanya) return { balasan: tanya, selesai: false };
    if (!noHpValid(noHp!)) return { balasan: PESAN_FORMAT_HP, selesai: false };

    const hp = normalisasiNoHp(noHp!);
    const id = await tambahAkun(sel(nama!, 100), hp);
    // Balasan sengaja umum kalau nomor sudah terdaftar, supaya tidak bisa dipakai mengecek nomor orang lain
    if (!id) {
      return {
        balasan: "Pendaftaran belum dapat diproses dengan data tersebut. Silakan datang ke cabang terdekat.",
        selesai: true,
      };
    }
    return {
      balasan: `Rekening atas nama ${nama} (${maskNoHp(hp)}) berhasil dibuat dengan ID ${id}. Silakan buat PIN sendiri lewat ATM atau aplikasi resmi. Jangan bagikan PIN kepada siapa pun.`,
      selesai: true,
    };
  },
});

// --- Cabang C: buka blokir (verifikasi OTP ke nomor terdaftar) ---
const bukaBlokir = createStep({
  id: "bukaBlokir",
  inputSchema: hasilKlasifikasi,
  outputSchema: hasilLayanan,
  suspendSchema: z.object({ pesan: z.string(), demoOtp: z.string().optional() }),
  resumeSchema: z.object({ otp: z.string().regex(/^\d{6}$/, "OTP harus 6 digit angka") }),
  execute: async ({ inputData, resumeData, suspend }) => {
    const { nama, noHp, ringkasanMasalah } = inputData.data;
    const tanya = mintaLengkapi("buka_blokir", inputData.data, ["nama", "noHp"]);
    if (tanya) return { balasan: tanya, selesai: false };
    if (!noHpValid(noHp!)) return { balasan: PESAN_FORMAT_HP, selesai: false };

    const hp = normalisasiNoHp(noHp!);
    const catat = (idAkun: string, status: string, alasan: string) =>
      catatBlokir({ idAkun, nama: sel(nama!, 100), alasan, status });

    // Batas percobaan: setelah 3 kali gagal, nomor ini dikunci 15 menit
    if (await terkunci(hp)) {
      await catat("-", "terkunci", `percobaan untuk ${maskNoHp(hp)}`);
      return { balasan: PESAN_TERKUNCI, selesai: true };
    }

    const akun = await cariAkunByHp(hp);
    const cocok = akun && rapiNama(akun.nama) === rapiNama(nama!) ? akun : undefined;

    // Tahap 1: kirim OTP ke nomor yang terdaftar, lalu workflow berhenti menunggu kode
    if (!resumeData) {
      let kode: string;
      if (cocok) {
        kode = await buatOtp(hp);
        // Simulasi SMS. Di sistem sungguhan kode dikirim lewat penyedia SMS dan TIDAK ditulis ke log.
        if (!process.env.VERCEL) {
          console.log(`[SIMULASI SMS ke ${cocok.no_hp}] Kode OTP buka blokir: ${kode} (berlaku 5 menit)`);
        }
      } else {
        // Data tidak cocok: tetap tampilkan kode palsu di mode demo, supaya tampilannya
        // sama persis dengan data yang cocok dan tidak bisa dipakai menebak data nasabah.
        kode = kodeAcak();
      }
      return await suspend({
        pesan: `Jika data Anda sesuai, kode OTP sudah dikirim lewat SMS ke ${maskNoHp(hp)}. Masukkan kode tersebut untuk melanjutkan. Jangan berikan kode ini kepada siapa pun.`,
        demoOtp: MODE_DEMO_OTP ? kode : undefined,
      });
    }

    // Tahap 2: cek OTP
    if (!cocok || !(await cekOtp(hp, resumeData.otp))) {
      await catatGagal(hp);
      await catat(akun?.id_akun ?? "-", "ditolak", "OTP salah atau kedaluwarsa");
      return { balasan: PESAN_GAGAL, selesai: true };
    }
    await resetGagal(hp);

    if (cocok.status !== "diblokir") {
      return { balasan: "Akun Anda tidak sedang diblokir, jadi tidak ada yang perlu dibuka.", selesai: true };
    }

    await ubahStatusAkun(cocok.id_akun, "aktif");
    await catat(cocok.id_akun, "disetujui", sel(ringkasanMasalah ?? "-"));
    return { balasan: `Blokir akun atas nama ${cocok.nama} (${maskNoHp(hp)}) sudah dibuka.`, selesai: true };
  },
});

// --- Cabang D: di luar layanan / maksud belum jelas / ditolak guardrail ---
const diLuarLayanan = createStep({
  id: "diLuarLayanan",
  inputSchema: hasilKlasifikasi,
  outputSchema: hasilLayanan,
  execute: async ({ inputData }) => {
    if (inputData.alasanTolak === "rahasia") return { balasan: PESAN_JANGAN_BAGIKAN_RAHASIA, selesai: false };
    if (inputData.alasanTolak === "injeksi") return { balasan: PESAN_DITOLAK, selesai: false };

    const { layanan, data } = inputData;
    // LLM menebak salah satu layanan tapi kurang yakin: minta konfirmasi
    if (layanan !== "di_luar_layanan") {
      return {
        balasan: `Maaf, apakah maksud Anda ingin ${MAKSUD[layanan]}? Mohon jelaskan sedikit lagi kebutuhan Anda.`,
        selesai: false,
      };
    }
    const sapaan = data.nama ? `Halo ${data.nama}, ` : "Maaf, ";
    return {
      balasan: `${sapaan}saya bisa membantu tiga hal: melaporkan masalah, membuka rekening baru, atau membuka blokir akun. Ada yang bisa kami bantu?`,
      selesai: false,
    };
  },
});

// --- Step akhir: ambil hasil cabang + guardrail output ---
const rapikan = createStep({
  id: "rapikan",
  inputSchema: z.object({
    terimaIssue: hasilLayanan.optional(),
    bukaRekening: hasilLayanan.optional(),
    bukaBlokir: hasilLayanan.optional(),
    diLuarLayanan: hasilLayanan.optional(),
  }),
  outputSchema: hasilLayanan,
  execute: async ({ inputData }) => {
    const hasil =
      inputData.terimaIssue ??
      inputData.bukaRekening ??
      inputData.bukaBlokir ??
      inputData.diLuarLayanan ?? { balasan: "Maaf, terjadi kendala. Silakan coba lagi.", selesai: true };

    // Jaring pengaman: nomor HP utuh yang lolos ke balasan tetap disamarkan
    return {
      balasan: hasil.balasan.replace(/(?:\+62|62|0)8\d{8,12}/g, (m) => maskNoHp(m)),
      selesai: hasil.selesai,
    };
  },
});

export const csWorkflow = createWorkflow({
  id: "cs-workflow",
  inputSchema: inputWorkflow,
  outputSchema: hasilLayanan,
})
  .then(klasifikasi)
  .branch([
    [async ({ inputData }) => bisaDiproses(inputData) && inputData.layanan === "terima_issue", terimaIssue],
    [async ({ inputData }) => bisaDiproses(inputData) && inputData.layanan === "buka_rekening_baru", bukaRekening],
    [async ({ inputData }) => bisaDiproses(inputData) && inputData.layanan === "buka_blokir", bukaBlokir],
    [async ({ inputData }) => !bisaDiproses(inputData), diLuarLayanan],
  ])
  .then(rapikan)
  .commit();
