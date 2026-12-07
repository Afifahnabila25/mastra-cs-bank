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
  var riwayat = []; // isi chat di tab ini, dikirim ke server supaya agent ingat percakapan

  // Session per tab: disimpan di sessionStorage, bertahan saat refresh,
  // hilang saat tab ditutup. Tab lain punya session sendiri.
  var KUNCI = "cs-chat-session";
  function simpanSession() {
    try { sessionStorage.setItem(KUNCI, JSON.stringify({ riwayat: riwayat })); } catch (e) {}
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

  function tampil(siapa, teks, pilihan) {
    var jam = jamSekarang();
    gambarBubble(siapa, teks, jam);
    riwayat.push({ siapa: siapa, teks: teks, jam: jam, pilihan: pilihan || [] });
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

  // Tombol jawaban cepat dari agent (misalnya Ya / Tidak). Hilang setelah nasabah membalas.
  function hapusPilihan() {
    var lama = document.getElementById("pilihan-agent");
    if (lama) lama.remove();
  }
  function gambarChips(daftar, id) {
    if (!daftar || !daftar.length) return;
    var wadah = document.createElement("div");
    wadah.className = "chips";
    if (id) wadah.id = id;
    daftar.forEach(function (p) {
      var label = typeof p === "string" ? p : p[0];
      var teks = typeof p === "string" ? p : p[1];
      var c = document.createElement("button");
      c.type = "button";
      c.className = "chip";
      c.textContent = label;
      c.addEventListener("click", function () {
        if (tombolKirim.disabled) return;
        kirim(teks);
      });
      wadah.appendChild(c);
    });
    list.appendChild(wadah);
    list.scrollTop = list.scrollHeight;
  }

  function kirim(teks) {
    hapusPilihan();
    // Riwayat sebelum pesan ini, maksimal 20 pesan terakhir
    var konteks = riwayat.slice(-20).map(function (m) {
      return { peran: m.siapa === "user" ? "nasabah" : "cs", teks: m.teks };
    });
    tampil("user", teks);
    tampilMengetik();
    tombolKirim.disabled = true;

    fetch("/chat/kirim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pesan: teks, riwayat: konteks })
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        hapusMengetik();
        tampil("bot", data.balasan, data.pilihan);
        gambarChips(data.pilihan, "pilihan-agent");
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

  document.getElementById("chat-baru").addEventListener("click", function () {
    try { sessionStorage.removeItem(KUNCI); } catch (e) {}
    location.reload();
  });

  // Pilihan cepat di awal chat: langsung terkirim, lalu agent menanyakan data yang kurang
  var pintas = [
    ["Gagal transfer", "Saya tidak bisa transfer"],
    ["Saldo terpotong", "Saldo saya terpotong tapi transaksinya gagal"],
    ["Tidak bisa login", "Saya tidak bisa login ke mobile banking"],
    ["Transaksi mencurigakan", "Ada transaksi di rekening saya yang tidak saya lakukan"],
    ["Buka rekening", "Saya ingin membuka rekening baru"],
    ["Buka blokir", "Saya ingin membuka blokir akun"]
  ];

  // Lanjutkan session tab ini kalau ada, kalau tidak mulai dari pesan pembuka
  var tersimpan = bacaSession();
  if (tersimpan && tersimpan.riwayat && tersimpan.riwayat.length) {
    riwayat = tersimpan.riwayat;
    riwayat.forEach(function (m, i) {
      gambarBubble(m.siapa, m.teks, m.jam);
      if (i === 0) gambarChips(pintas);
    });
    var akhir = riwayat[riwayat.length - 1];
    if (akhir && akhir.siapa === "bot") gambarChips(akhir.pilihan, "pilihan-agent");
  } else {
    tampil("bot", "Halo, selamat datang. Saya bisa membantu kendala seperti gagal transfer, saldo terpotong, tidak bisa login, atau transaksi mencurigakan, juga membuka rekening baru dan membuka blokir akun. Ceritakan saja kendala Anda, atau pilih salah satu di bawah.");
    gambarChips(pintas);
  }
</script>
</body>
</html>`;
