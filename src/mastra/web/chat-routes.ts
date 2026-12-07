import { registerApiRoute } from "@mastra/core/server";
import { halamanChat } from "./chat-page";
import { masihDalamKuota, adaRahasia, mencurigakan, maskNoHp, PESAN_DITOLAK, PESAN_JANGAN_BAGIKAN_RAHASIA } from "../guardrails";
import { agenCs, jawabanSchema, type Jawaban } from "../agents/agen-cs";

type Pesan = { peran: "nasabah" | "cs"; teks: string };

// Ambil riwayat dari halaman chat, buang yang bentuknya tidak sesuai atau berisi data rahasia/injeksi
function bersihkanRiwayat(mentah: unknown): Pesan[] {
  if (!Array.isArray(mentah)) return [];
  return mentah
    .filter(
      (m): m is Pesan =>
        !!m && (m.peran === "nasabah" || m.peran === "cs") && typeof m.teks === "string",
    )
    .filter((m) => !adaRahasia(m.teks) && !mencurigakan(m.teks))
    .slice(-20)
    .map((m) => ({ peran: m.peran, teks: m.teks.slice(0, 1000) }));
}

// Tombol Ya/Tidak muncul kalau agent menutup balasan dengan pertanyaan ya/tidak
function tombolDariBalasan(teks: string): string[] {
  return /\(ya\s*\/\s*tidak\)\s*\??\s*$/i.test(teks) ? ["Ya", "Tidak"] : [];
}

// Guardrail output: nomor HP utuh yang lolos ke balasan tetap disamarkan
const samarkan = (j: Jawaban): Jawaban => ({
  ...j,
  balasan: j.balasan.replace(/(?:\+62|62|0)8\d{8,12}/g, (m) => maskNoHp(m)),
});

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
      let body: { pesan?: unknown; riwayat?: unknown };
      try {
        body = await c.req.json();
      } catch {
        return c.json({ balasan: "Format permintaan tidak valid.", pilihan: [] }, 400);
      }

      const pesan = typeof body.pesan === "string" ? body.pesan.trim() : "";
      if (!pesan) return c.json({ balasan: "Pesan kosong.", pilihan: [] }, 400);
      if (pesan.length > 500) {
        return c.json({ balasan: "Pesan terlalu panjang (maksimal 500 karakter).", pilihan: [] }, 400);
      }

      // Guardrail input: tidak diteruskan ke LLM sama sekali
      if (adaRahasia(pesan)) return c.json({ balasan: PESAN_JANGAN_BAGIKAN_RAHASIA, pilihan: [] });
      if (mencurigakan(pesan)) return c.json({ balasan: PESAN_DITOLAK, pilihan: [] });

      try {
        // Batas pesan per pengunjung, supaya link publik tidak dipakai menghabiskan kuota
        const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "lokal";
        if (!(await masihDalamKuota(`ip:${ip}`))) {
          return c.json(
            { balasan: "Terlalu banyak pesan dalam waktu singkat. Silakan coba lagi beberapa menit lagi.", pilihan: [] },
            429,
          );
        }

        // Riwayat tab ini + pesan terbaru, dalam format pesan untuk agent
        const pesanAgent = [
          ...bersihkanRiwayat(body.riwayat).map((m) =>
            m.peran === "nasabah"
              ? { role: "user" as const, content: m.teks }
              : { role: "assistant" as const, content: m.teks },
          ),
          { role: "user" as const, content: pesan },
        ];

        // Satu panggilan agent: model boleh memanggil tools beberapa kali, lalu membalas dengan teks
        const hasil = await agenCs.generate(pesanAgent, { maxSteps: 6 });
        const teks = (hasil.text ?? "").trim();
        if (!teks) {
          // Biasanya karena model berhenti di tengah pemanggilan tool atau error dari Gemini
          console.warn("[chat] balasan agent kosong:", { finishReason: hasil.finishReason, error: hasil.error });
        }

        // Bentuk jawaban akhir divalidasi Zod sebelum dikirim ke halaman chat
        const jawaban = jawabanSchema.parse({
          balasan: teks || "Maaf, saya belum menangkap maksud Anda. Bisa diceritakan lagi kendalanya?",
          pilihan: tombolDariBalasan(teks),
        });
        return c.json(samarkan(jawaban));
      } catch (err) {
        // Detail error hanya di log server, nasabah cukup dapat pesan umum
        console.error("[chat] gagal memproses pesan:", err);
        return c.json({ balasan: "Maaf, sedang ada kendala. Silakan coba lagi sebentar lagi.", pilihan: [] }, 500);
      }
    },
  }),

  // Di Vercel, halaman utama langsung diarahkan ke chat
  ...(process.env.VERCEL
    ? [registerApiRoute("/", { method: "GET", handler: async (c) => c.redirect("/chat") })]
    : []),
];
