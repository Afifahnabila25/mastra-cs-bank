// Halaman chat disimpan sebagai string supaya ikut ter-bundle oleh mastra dev
// (tidak perlu membaca file HTML terpisah saat server berjalan).
export const halamanChat = /* html */ `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Layanan Nasabah</title>
<style>
  :root {
    --navy: #17324d;
    --navy-2: #22476b;
    --bg: #e9edf1;
    --line: #d7dde4;
    --text: #1d2733;
    --muted: #6b7785;
    --amber: #b7791f;
    --amber-bg: #fdf6e8;
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body {
    background: var(--bg);
    color: var(--text);
    font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    display: flex;
    justify-content: center;
  }
  .app {
    width: 100%;
    max-width: 460px;
    height: 100dvh;
    background: #fff;
    display: flex;
    flex-direction: column;
    border-left: 1px solid var(--line);
    border-right: 1px solid var(--line);
  }
  @media (min-width: 520px) {
    body { align-items: center; padding: 24px 0; }
    .app { height: min(760px, calc(100dvh - 48px)); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
  }

  header {
    background: var(--navy);
    color: #fff;
    padding: 14px 18px;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .logo {
    width: 36px; height: 36px; border-radius: 9px;
    background: #fff; color: var(--navy);
    display: grid; place-items: center;
    font-weight: 700; font-size: 14px; letter-spacing: .5px;
  }
  header h1 { font-size: 15px; margin: 0; font-weight: 600; }
  header p { margin: 1px 0 0; font-size: 12.5px; color: #b9c8d8; }
  #chat-baru {
    margin-left: auto;
    border: 1px solid #3f5f80; background: transparent; color: #dbe6f0;
    border-radius: 8px; padding: 6px 10px; font: inherit; font-size: 12.5px; cursor: pointer;
  }
  #chat-baru:hover { background: #22476b; }
  .online { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #4ade80; margin-right: 5px; }

  #pesan-list {
    flex: 1;
    overflow-y: auto;
    padding: 18px 14px 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    background: #f6f8fa;
  }
  .bubble {
    max-width: 82%;
    padding: 9px 12px;
    border-radius: 12px;
    white-space: pre-wrap;
    word-wrap: break-word;
  }
  .bot { align-self: flex-start; background: #fff; border: 1px solid var(--line); border-bottom-left-radius: 4px; }
  .user { align-self: flex-end; background: var(--navy-2); color: #fff; border-bottom-right-radius: 4px; }
  .jam { display: block; font-size: 11px; margin-top: 3px; opacity: .6; text-align: right; }

  .chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 2px 0 4px; }
  .chip {
    border: 1px solid var(--navy-2); background: #fff; color: var(--navy-2);
    border-radius: 999px; padding: 6px 12px; font: inherit; font-size: 13px; cursor: pointer;
  }
  .chip:hover { background: #eef3f8; }

  .mengetik { display: inline-flex; gap: 4px; padding: 12px 14px; }
  .mengetik span { width: 6px; height: 6px; border-radius: 50%; background: #9aa6b2; animation: naik 1s infinite; }
  .mengetik span:nth-child(2) { animation-delay: .15s; }
  .mengetik span:nth-child(3) { animation-delay: .3s; }
  @keyframes naik { 0%, 60%, 100% { transform: translateY(0); opacity: .5; } 30% { transform: translateY(-4px); opacity: 1; } }

  #banner-otp {
    display: none;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    background: var(--amber-bg);
    border-top: 1px solid #f1dfb8;
    color: var(--amber);
    font-size: 13px;
    padding: 8px 14px;
  }
  #banner-otp.aktif { display: flex; }
  #banner-otp button { border: 0; background: none; color: var(--amber); font: inherit; font-weight: 600; cursor: pointer; text-decoration: underline; }

  form {
    display: flex;
    gap: 8px;
    padding: 10px 12px;
    border-top: 1px solid var(--line);
    background: #fff;
  }
  #input {
    flex: 1;
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 10px 12px;
    font: inherit;
    resize: none;
    max-height: 120px;
  }
  #input:focus { outline: 2px solid #9cc0e3; outline-offset: 0; border-color: transparent; }
  #kirim {
    border: 0; border-radius: 10px; padding: 0 16px;
    background: var(--navy); color: #fff; font: inherit; font-weight: 600; cursor: pointer;
  }
  #kirim:disabled { opacity: .5; cursor: default; }
  .catatan { font-size: 11.5px; color: var(--muted); text-align: center; padding: 0 12px 10px; background: #fff; }
</style>
</head>
<body>
<div class="app">
  <header>
    <div class="logo">CS</div>
    <div>
      <h1>Layanan Nasabah</h1>
      <p><span class="online"></span>Online · demo magang</p>
    </div>
    <button type="button" id="chat-baru">Chat baru</button>
  </header>

  <div id="pesan-list" aria-live="polite"></div>

  <div id="banner-otp">
    <span>Menunggu kode OTP dari SMS</span>
    <button type="button" id="batal">Batal</button>
  </div>

  <form id="form">
    <textarea id="input" rows="1" maxlength="500" placeholder="Tulis pesan..." autocomplete="off"></textarea>
    <button id="kirim" type="submit">Kirim</button>
  </form>
  <div class="catatan">Kami tidak pernah meminta PIN atau password Anda.</div>
</div>

<script>
  var list = document.getElementById("pesan-list");
  var form = document.getElementById("form");
  var input = document.getElementById("input");
  var tombolKirim = document.getElementById("kirim");
  var banner = document.getElementById("banner-otp");
  var runId = null; // terisi kalau workflow sedang menunggu OTP
  var riwayat = []; // isi chat di tab ini
  var awalKonteks = 0; // riwayat yang dikirim ke server dimulai dari sini (reset setiap permintaan selesai)

  // Session per tab: disimpan di sessionStorage, bertahan saat refresh,
  // hilang saat tab ditutup. Tab lain punya session sendiri.
  var KUNCI = "cs-chat-session";
  function simpanSession() {
    try { sessionStorage.setItem(KUNCI, JSON.stringify({ riwayat: riwayat, runId: runId, awalKonteks: awalKonteks })); } catch (e) {}
  }
  function bacaSession() {
    try { return JSON.parse(sessionStorage.getItem(KUNCI) || "null"); } catch (e) { return null; }
  }

  function jamSekarang() {
    var d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  // textContent (bukan innerHTML) supaya isi pesan tidak bisa menyisipkan HTML/script
  function gambarBubble(siapa, teks, jam) {
    var b = document.createElement("div");
    b.className = "bubble " + siapa;
    b.textContent = teks;
    var j = document.createElement("span");
    j.className = "jam";
    j.textContent = jam;
    b.appendChild(j);
    list.appendChild(b);
    list.scrollTop = list.scrollHeight;
  }

  function tampil(siapa, teks) {
    var jam = jamSekarang();
    gambarBubble(siapa, teks, jam);
    riwayat.push({ siapa: siapa, teks: teks, jam: jam });
    simpanSession();
  }

  function tampilMengetik() {
    var b = document.createElement("div");
    b.className = "bubble bot mengetik";
    b.id = "mengetik";
    b.innerHTML = "<span></span><span></span><span></span>";
    list.appendChild(b);
    list.scrollTop = list.scrollHeight;
  }

  function hapusMengetik() {
    var b = document.getElementById("mengetik");
    if (b) b.remove();
  }

  function modeOtp(aktif) {
    banner.classList.toggle("aktif", aktif);
    input.placeholder = aktif ? "Masukkan 6 digit kode OTP" : "Tulis pesan...";
    input.inputMode = aktif ? "numeric" : "text";
  }

  // Riwayat sejak permintaan terakhir selesai, tanpa pesan yang sedang dikirim.
  // Dipakai server supaya bot ingat data yang sudah disebut (follow-up).
  function konteksPercakapan() {
    return riwayat.slice(awalKonteks, -1).slice(-10).map(function (m) {
      return { peran: m.siapa === "user" ? "nasabah" : "cs", teks: m.teks };
    });
  }

  function kirim(teks) {
    tampil("user", teks);
    tampilMengetik();
    tombolKirim.disabled = true;

    fetch("/chat/kirim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pesan: teks, runId: runId, riwayat: konteksPercakapan() })
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        runId = data.runId || null;
        hapusMengetik();
        tampil("bot", data.balasan);
        // Permintaan sudah tuntas: pesan berikutnya dianggap percakapan baru
        if (data.selesai) awalKonteks = riwayat.length;
        simpanSession();
        modeOtp(Boolean(runId));
      })
      .catch(function () {
        hapusMengetik();
        tampil("bot", "Koneksi ke server terputus. Pastikan server masih berjalan, lalu coba lagi.");
      })
      .finally(function () {
        tombolKirim.disabled = false;
        input.focus();
      });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var teks = input.value.trim();
    if (!teks || tombolKirim.disabled) return;
    input.value = "";
    input.style.height = "";
    kirim(teks);
  });

  // Enter = kirim, Shift+Enter = baris baru
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  input.addEventListener("input", function () {
    input.style.height = "";
    input.style.height = Math.min(input.scrollHeight, 120) + "px";
  });

  document.getElementById("batal").addEventListener("click", function () {
    runId = null;
    modeOtp(false);
    tampil("bot", "Permintaan buka blokir dibatalkan. Ada lagi yang bisa kami bantu?");
    awalKonteks = riwayat.length;
    simpanSession();
  });

  document.getElementById("chat-baru").addEventListener("click", function () {
    try { sessionStorage.removeItem(KUNCI); } catch (e) {}
    location.reload();
  });

  var pintas = [
    ["Laporkan masalah", "Saya ingin melaporkan masalah. Nama: , No HP: , Masalah: "],
    ["Buka rekening", "Saya ingin membuka rekening baru. Nama: , No HP: "],
    ["Buka blokir", "Saya ingin membuka blokir akun. Nama: , No HP: "]
  ];
  function gambarPintas() {
    var wadah = document.createElement("div");
    wadah.className = "chips";
    pintas.forEach(function (p) {
      var c = document.createElement("button");
      c.type = "button";
      c.className = "chip";
      c.textContent = p[0];
      c.addEventListener("click", function () {
        input.value = p[1];
        input.focus();
      });
      wadah.appendChild(c);
    });
    list.appendChild(wadah);
  }

  // Lanjutkan session tab ini kalau ada, kalau tidak mulai dari pesan pembuka
  var tersimpan = bacaSession();
  if (tersimpan && tersimpan.riwayat && tersimpan.riwayat.length) {
    riwayat = tersimpan.riwayat;
    runId = tersimpan.runId || null;
    awalKonteks = tersimpan.awalKonteks || 0;
    riwayat.forEach(function (m, i) {
      gambarBubble(m.siapa, m.teks, m.jam);
      if (i === 0) gambarPintas();
    });
    modeOtp(Boolean(runId));
  } else {
    tampil("bot", "Halo, selamat datang. Saya bisa membantu Anda untuk melaporkan masalah, membuka rekening baru, atau membuka blokir akun. Silakan tulis kebutuhan Anda beserta nama lengkap dan nomor HP.");
    gambarPintas();
  }
</script>
</body>
</html>`;
