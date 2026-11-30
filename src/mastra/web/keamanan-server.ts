// Route bawaan Mastra (/api/agents, /api/workflows, ...) bisa dipakai untuk menjalankan workflow
// dan membaca data run (termasuk nama dan nomor HP) tanpa lewat guardrails halaman chat.
// Di Vercel (publik) route itu ditutup. Di laptop (npm run dev) tetap terbuka supaya Studio jalan.
const tutupDiProduksi = async (_c: unknown, next: () => Promise<void>) => {
  if (process.env.VERCEL) return new Response("Not Found", { status: 404 });
  await next();
};

export const middlewareServer = [{ path: "/api/*", handler: tutupDiProduksi }];
