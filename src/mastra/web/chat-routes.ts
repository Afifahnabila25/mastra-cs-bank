import { registerApiRoute } from "@mastra/core/server";
import { halamanChat } from "./chat-page";
import { masihDalamKuota } from "../guardrails";

// runId dari Mastra berbentuk UUID; tolak apa pun selain itu
const POLA_RUN_ID = /^[0-9a-f-]{36}$/i;

type Respons = { balasan: string; selesai: boolean; runId?: string };
type Pesan = { peran: "nasabah" | "cs"; teks: string };

// Ubah hasil workflow menjadi balasan untuk halaman chat
function keBalasan(hasil: any): Respons {
  if (hasil?.status === "suspended") {
    const payload = hasil.steps?.bukaBlokir?.suspendPayload ?? {};
    let balasan: string =
      payload.pesan ?? "Kode OTP sudah dikirim ke nomor terdaftar. Masukkan kode tersebut untuk melanjutkan.";
    if (payload.demoOtp) {
      balasan += `\n\n[MODE DEMO] Kode OTP: ${payload.demoOtp}\nDi aplikasi sungguhan, kode ini dikirim lewat SMS dan tidak ditampilkan di sini.`;
    }
    return { balasan, selesai: false };
  }
  if (hasil?.status === "success") {
    return {
      balasan: hasil.result?.balasan ?? "Permintaan Anda sudah diproses.",
      selesai: Boolean(hasil.result?.selesai),
    };
  }
  // failed: termasuk input yang ditolak schema
  return { balasan: "Maaf, pesan tidak dapat diproses. Silakan coba lagi.", selesai: false };
}

// Ambil riwayat dari halaman chat, buang yang bentuknya tidak sesuai
function bersihkanRiwayat(mentah: unknown): Pesan[] {
  if (!Array.isArray(mentah)) return [];
  return mentah
    .filter(
      (m): m is Pesan =>
        !!m && (m.peran === "nasabah" || m.peran === "cs") && typeof m.teks === "string",
    )
    .slice(-10)
    .map((m) => ({ peran: m.peran, teks: m.teks.slice(0, 500) }));
}

export const chatRoutes = [
  // Halaman chat: buka /chat
  registerApiRoute("/chat", {
    method: "GET",
    handler: async (c) => c.html(halamanChat),
  }),

  // Endpoint yang dipanggil halaman chat setiap kali nasabah mengirim pesan
  registerApiRoute("/chat/kirim", {
    method: "POST",
    handler: async (c) => {
      let body: { pesan?: unknown; runId?: unknown; riwayat?: unknown };
      try {
        body = await c.req.json();
      } catch {
        return c.json({ balasan: "Format permintaan tidak valid.", selesai: false }, 400);
      }

      const pesan = typeof body.pesan === "string" ? body.pesan.trim() : "";
      const runId =
        typeof body.runId === "string" && POLA_RUN_ID.test(body.runId) ? body.runId : undefined;

      if (!pesan) return c.json({ balasan: "Pesan kosong.", selesai: false }, 400);
      if (pesan.length > 500) {
        return c.json({ balasan: "Pesan terlalu panjang (maksimal 500 karakter).", selesai: false }, 400);
      }

      try {
        // Batas pesan per pengunjung, supaya link publik tidak dipakai menghabiskan kuota
        const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "lokal";
        if (!(await masihDalamKuota(`ip:${ip}`))) {
          return c.json(
            { balasan: "Terlalu banyak pesan dalam waktu singkat. Silakan coba lagi beberapa menit lagi.", selesai: false },
            429,
          );
        }

        const workflow = c.get("mastra").getWorkflow("csWorkflow");

        // Ada run yang sedang menunggu OTP: pesan ini dianggap sebagai kode OTP
        if (runId) {
          if (pesan.toLowerCase() === "batal") {
            return c.json({ balasan: "Permintaan buka blokir dibatalkan.", selesai: true });
          }
          const otp = pesan.replace(/\D/g, "");
          if (otp.length !== 6) {
            return c.json({ balasan: 'Masukkan 6 digit kode OTP, atau ketik "batal".', selesai: false, runId });
          }
          const run = await workflow.createRun({ runId });
          const hasil = await run.resume({ step: "bukaBlokir", resumeData: { otp } });
          return c.json(keBalasan(hasil));
        }

        // Pesan baru: jalankan workflow dengan riwayat percakapan tab ini
        const run = await workflow.createRun();
        const hasil = await run.start({ inputData: { pesan, riwayat: bersihkanRiwayat(body.riwayat) } });
        const respons = keBalasan(hasil);
        if (hasil.status === "suspended") respons.runId = run.runId;
        return c.json(respons);
      } catch (err) {
        // Detail error hanya di log server, nasabah cukup dapat pesan umum
        console.error("[chat] gagal memproses pesan:", err);
        return c.json({ balasan: "Maaf, sedang ada kendala. Silakan coba lagi sebentar lagi.", selesai: false }, 500);
      }
    },
  }),

  // Di Vercel, halaman utama langsung diarahkan ke chat
  ...(process.env.VERCEL
    ? [registerApiRoute("/", { method: "GET", handler: async (c) => c.redirect("/chat") })]
    : []),
];
