# Autobot by Noble — panel generate bot WhatsApp

## Cara pasang di VPS/server (butuh internet & Node.js)

1. Taruh source bot kamu (folder hasil `azri-cpanel-xrina-fakeswa.zip` yang sudah diekstrak,
   **TANPA folder `session` dan tanpa `data.json`/`db.json`**) di folder bernama `bot-source`
   sejajar dengan folder `panel` ini:

   ```
   sesuatu/
     ├─ panel/        <- isi paket ini
     └─ bot-source/   <- source bot kamu (lib/, index.js, config.js, dst)
   ```

2. Pastikan tool `zip` terpasang (buat fitur Deploy to ZIP):
   ```bash
   # Termux
   pkg install zip
   # Debian/Ubuntu/VPS
   apt install zip -y
   ```

3. Jalankan panel (tanpa `npm install`, tidak ada dependency luar):
   ```bash
   cd panel
   PORT=3000 MAX_RUNNING=5 node server.js
   ```
   - `MAX_RUNNING` = jumlah bot yang boleh nyala bersamaan di server ini. Sesuaikan dengan kuat RAM/CPU servermu.
   - Buka `http://ip-server-kamu:3000` di browser.

4. Supaya tetap jalan walau SSH ditutup, pakai `pm2` atau `screen`/`tmux`, misalnya:
   ```bash
   screen -S panel
   PORT=3000 MAX_RUNNING=5 node server.js
   # Ctrl+A lalu D buat keluar dari screen tanpa mematikan prosesnya
   ```

## Yang sudah berjalan sesuai permintaan

- **Fitur di-checklist itu NYATA**, diambil langsung dari `lib/menus.js` punya bot kamu — bukan daftar karangan.
  Kalau kamu nambah command baru ke bot, otomatis muncul juga di checklist tanpa perlu edit kode panel.
- **Deploy to ZIP**: user dapat source bot utuh + `config.js` sudah keisi nama bot/owner, siap dijalankan
  di server mereka sendiri. **Tanpa enkripsi** — semua kode bisa dibaca dan dicek sendiri oleh user,
  sesuai yang kamu minta (no enc).
- **Langsung Buat Bot**: server panel yang jalanin botnya (proses `node index.js` di folder tersendiri per bot),
  lalu user tinggal masukin nomor di tab pairing dan nunggu kode.
- **Anti-spam pairing**: 1 nomor maksimal 3x percobaan pairing, lewat dari itu dikunci 24 jam otomatis,
  dengan pesan persis seperti yang kamu minta.
- **Limit kapasitas server**: kalau slot `MAX_RUNNING` penuh, baik tombol "Langsung Buat Bot" maupun mulai
  pairing langsung ditolak dengan pop-up merah peringatan risiko (server penuh / risiko WA diblokir),
  ditandatangani "Azri & Team Noble".
- **`.owner`**: sudah ada di bot kamu, otomatis ngirim kontak sesuai `creator` + `devs[0]` dari `config.js`
  — begitu config digenerate dengan nama & nomor owner, `.owner` otomatis jawab data owner itu.

## PENTING — soal API key

`config.js` asli kamu berisi beberapa API key berbayar (`nexaKey`, `dinonicKey`, `kyzzKey`, `elevenApiKey`, dll)
dan kredensial panel Pterodactyl (`plta`/`pltc`). Kalau config itu disalin apa adanya ke tiap bot yang
di-generate dan dibagikan ke publik, **semua key itu ikut tersebar** ke setiap orang yang pakai panel —
bisa dilihat siapa saja yang buka file config-nya, lalu disalahgunakan atau bikin key-nya diblokir providernya.

Panel ini otomatis **mengosongkan semua field yang mengandung kata "key" serta `plta`/`pltc`** di setiap hasil
generate (baik ZIP maupun deploy langsung), supaya bot hasil generate tidak membawa kredensial berbayar kamu.
Command yang butuh key itu (misal `.suno`, `.hd`, panel Pterodactyl) akan nonaktif/error di bot hasil generate
sampai kamu isi sendiri — itu memang sengaja, bukan bug.

Kalau mau command2 itu tetap jalan buat semua user generate, caranya bukan nempel key asli ke tiap bot,
tapi bikin endpoint proxy di server panel kamu sendiri (key disimpan di server panel, bot generate manggil
endpoint panel, bukan manggil API aslinya langsung). Itu kerjaan tambahan yang belum dibuat di sini.

## Yang BELUM/TIDAK dibuat (dan kenapa)

- **Fitur buat menipu**: tidak ada dan tidak akan dibuatkan.
- **Pop up "server penuh" untuk kasus lain** di luar yang dites (habis RAM beneran, proses crash tiba-tiba)
  belum ada pemantauan RAM/CPU real-time — `MAX_RUNNING` cuma menghitung instance yang statusnya
  "running"/"pairing" di database, bukan memantau RAM server sungguhan. Kalau servernya kecil,
  turunkan `MAX_RUNNING` ke angka aman (mulai dari 3-5 lalu naikkan pelan sambil dipantau).
- Thumbnail bot (upload foto) di form builder baru tampilan saja, belum disambungkan buat dipasang
  sebagai foto profil WhatsApp bot otomatis — itu butuh panggilan API WhatsApp terpisah pas bot connect.

## Yang sudah dites di sandbox (tanpa internet)

✅ Baca daftar fitur asli dari `lib/menus.js`
✅ Generate `config.js` per bot + pengosongan semua key
✅ Deploy to ZIP (isi file, nama file, config benar)
✅ Deploy direct → masuk daftar instance
✅ Limit kapasitas (503 + pesan warning saat penuh)
✅ Anti-spam pairing (percobaan ke-4 di nomor yang sama langsung dikunci 24 jam)

**BELUM dites** (butuh internet + nomor WA asli, tidak bisa dilakukan di sandbox ini):
❌ Pairing sungguhan sampai bot kekoneksi ke WhatsApp
❌ Tampilan web di browser asli (cuma dites lewat `curl`, belum classic diklik manual)

Sebelum dipakai publik, coba dulu generate 1 bot buat diri sendiri dan pairing manual sampai masuk,
pastikan alurnya mulus dari ujung ke ujung.
