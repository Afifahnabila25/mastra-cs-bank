# mastra-cs-bank

Chatbot customer service bank sederhana yang dibangun dengan [Mastra](https://mastra.ai). Nasabah berbicara lewat halaman web chat. Sebuah agent (Gemini) memahami keluhan, bertanya balik jika data belum lengkap, lalu memanggil tool yang memverifikasi nasabah dan membaca atau mengubah data di database.

Dibuat sebagai tugas belajar Mastra di magang AI Engineer, DOT Indonesia.

## Layanan

| Layanan | Yang dilakukan | Verifikasi |
|---|---|---|
| Terima laporan kendala | Mencatat keluhan nasabah sebagai tiket | Tidak perlu |
| Buka rekening baru | Membuat akun baru (menolak jika no. HP sudah terdaftar) | Data dicatat, nama ibu kandung disimpan sebagai hash |
| Cek status akun | Memberi tahu status akun, misalnya saat nasabah gagal transfer | Nama, no. HP, nama ibu kandung |
| Buka blokir | Mengubah status akun dari `diblokir` menjadi `aktif` | Nama, no. HP, nama ibu kandung |
| Blokir sementara | Memblokir akun, misalnya saat ada transaksi mencurigakan | Nama, no. HP, nama ibu kandung |

Bot menanyakan hanya data yang belum diberikan, dan tidak menyebut status akun sebelum verifikasi lolos.

## Cara kerja

Pendekatannya Agent + Tools. Agent (Gemini + instruksi) memutuskan langkah berikutnya, sedangkan tool (kode TypeScript) yang benar-benar memverifikasi dan mengubah data. Semua aturan keamanan ada di kode, bukan diserahkan ke model.

```mermaid
flowchart TD
    A[Nasabah mengetik di /chat] --> B["POST /chat/kirim<br/>(chat-routes.ts)"]
    B --> C{"Pemeriksaan<br/>(guardrails.ts)"}
    C -->|PIN/OTP/password, injection, kuota habis| X[Ditolak, tanpa memanggil model]
    C -->|lolos| D["Agent + Gemini<br/>(agen-cs.ts)"]
    D -->|data kurang| R[Pertanyaan balik]
    D -->|data lengkap| E["Tool<br/>(cs-tools.ts)"]
    E --> F["Verifikasi<br/>nama + no. HP + nama ibu"]
    F -->|gagal| G["Pesan seragam<br/>3x gagal = dikunci 15 menit"]
    F -->|lolos| H["Database<br/>(data-store.ts, db.ts)"]
    H --> D
    D --> R
    G --> D
    R --> S[Balasan ke chat]
    X --> S
```

Riwayat percakapan disimpan di `sessionStorage` browser (satu sesi per tab, tanpa login) dan dikirim ulang setiap pesan, karena server tidak menyimpan sesi.

## Keamanan

1. **Sebelum model:** regex menolak pesan berisi PIN, OTP, atau password yang disertai angka, serta upaya prompt injection. Ada batas 20 pesan per 10 menit per IP. Riwayat dibersihkan sebelum dikirim ke model.
2. **Di dalam tool:** verifikasi dilakukan kode. Gagal 3 kali dalam 15 menit, nomor dikunci. Pesan gagal dibuat seragam supaya tidak bisa dipakai menebak data.
3. **Data:** nama ibu kandung disimpan sebagai hash (scrypt + salt), no. HP di balasan disamarkan (`0812****890`), dan isian CSV disaring dari formula injection.
4. **Di Vercel:** jalur bawaan Mastra `/api/*` diblokir (`keamanan-server.ts`) supaya agent tidak bisa dipanggil tanpa melewati pemeriksaan di `/chat/kirim`.

Batasan: yang diketik nasabah dikirim ke model sebagai bagian percakapan. OTP belum dipakai, verifikasi hanya dengan nama ibu kandung.

## Teknologi

- Mastra (`Agent`, `createTool`, `LibSQLStore`, `registerApiRoute`, `VercelDeployer`)
- Zod + TypeScript
- Google Gemini lewat model router Mastra (`gemini-3.5-flash`, cadangan `gemini-3.5-flash-lite`)
- libsql: file `mastra.db` untuk lokal, [Turso](https://turso.tech) untuk Vercel
- Vercel untuk hosting

## Struktur

```
src/mastra/
  index.ts                   registrasi agent, storage, rute web, middleware, deployer
  guardrails.ts              regex, kuota, penguncian, hash nama ibu, penyamaran no. HP
  agents/agen-cs.ts          agent: model, instruksi, daftar tool
  tools/cs-tools.ts          lima tool + fungsi verifikasi
  storage/db.ts              koneksi database dan pembuatan tabel
  storage/data-store.ts      fungsi baca/tulis data
  web/chat-page.ts           tampilan chat
  web/chat-routes.ts         rute /chat dan /chat/kirim
  web/keamanan-server.ts     middleware, blokir /api/* di Vercel
  workflows/workflow.ts      workflow contoh bawaan template (tidak dipakai bot)
scripts/
  isi-data-awal.ts           mengisi akun dari data/Akun.csv ke database
  ubah-status.ts             mengubah status akun lewat terminal
data/
  Akun.csv                   data awal (fiktif)
```

## Data

Lima tabel dalam satu database: `cs_akun`, `cs_issue`, `cs_blokir` (data bisnis), serta `cs_gagal` dan `cs_kuota` (keamanan). Tabel dibuat otomatis oleh `db.ts`.

## Cara menjalankan (lokal)

Prasyarat: Node.js 20.19 atau lebih baru.

```bash
npm install
cp .env.example .env
```

Isi `.env`:

```
GOOGLE_GENERATIVE_AI_API_KEY=isi_api_key_kamu
```

API key gratis bisa dibuat di [Google AI Studio](https://aistudio.google.com). Tanpa `TURSO_DATABASE_URL`, aplikasi memakai database lokal `mastra.db`.

Isi akun contoh ke database, lalu jalankan:

```bash
npx tsx --env-file=.env scripts/isi-data-awal.ts
npm run dev
```

- Web chat: `http://localhost:4111/chat`
- Mastra Studio: `http://localhost:4111` (lihat Agents → Agen CS Bank, dan Traces untuk jejak tiap percakapan)

## Deploy ke Vercel

1. Buat database di Turso, lalu isi di Vercel (Settings → Environment Variables): `GOOGLE_GENERATIVE_AI_API_KEY`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`.
2. Isi data awal ke Turso dengan `scripts/isi-data-awal.ts` (jalankan dengan `.env` yang berisi URL dan token Turso).
3. Deploy: `npx vercel deploy --prod`. Perubahan environment variable baru berlaku pada deploy berikutnya.

Jangan masukkan `.env` atau `.env.local` ke Git.

## Akun contoh untuk dicoba

Data di `data/Akun.csv` fiktif. Kolom `nama_ibu_kandung` di CSV hanya untuk data awal, di database tersimpan sebagai hash.

| Nama | No. HP | Status awal |
|---|---|---|
| Budi Santoso | 081234567890 | diblokir |
| Sari Dewi | 081298765432 | aktif |
| Ifah | 082511200400 | aktif |

Nama ibu kandung tiap akun ada di `data/Akun.csv`.

## Contoh percakapan

- "Gabisa transfer" lalu isi nama, no. HP, dan nama ibu: bot menemukan akun diblokir dan menawarkan buka blokir.
- "Ada transaksi yang tidak saya kenal": bot memverifikasi lalu menawarkan blokir sementara.
- "Mau buka rekening baru": bot meminta data yang kurang lalu membuat akun.
- "pin saya 123456": ditolak sebelum sampai ke model.

Untuk mengembalikan Budi ke keadaan diblokir sebelum demo:

```bash
npx tsx --env-file=.env scripts/ubah-status.ts 081234567890 diblokir
```

## Catatan

- **Model:** nama model Gemini sering berganti dan kadang kena batas kuota (429) atau sibuk (503). Daftar model diatur di `MODEL_CS` pada `src/mastra/agents/agen-cs.ts`, dengan model cadangan dan percobaan ulang otomatis.
- **Studio:** hanya dipakai di lokal. Studio `mastra dev` memakai alamat `localhost:4111`, jadi tidak bisa dibuka dari luar lewat ngrok atau port forwarding.

## Rencana berikutnya

- OTP sebagai lapisan verifikasi tambahan
- Evaluasi otomatis kualitas jawaban
- Batas penggunaan yang lebih ketat dan login nasabah
