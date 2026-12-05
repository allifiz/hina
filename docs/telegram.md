# Menjalankan Hina di WhatsApp + Telegram

Hina bisa jalan di WhatsApp (Baileys), Telegram, atau **dua-duanya sekaligus
dalam satu proses**. Semua logika
(persona, memori, mood, reminder, perintah owner, voice note, gambar) sama;
bedanya cuma di "socket". `services/telegram-adapter.js` meniru socket Baileys
di atas Telegram Bot API (long polling), jadi tidak perlu domain, webhook, atau
port terbuka di VPS.

## 1. Buat bot

1. Chat **@BotFather** di Telegram → `/newbot` → ikuti langkahnya.
2. Simpan token yang diberikan (format `123456:ABC-...`).
3. Chat **@userinfobot** untuk tahu user ID Telegram kamu (angka).

## 2. Isi `.env` di VPS

```env
# whatsapp | telegram | whatsapp,telegram (dua-duanya)
BOT_PLATFORM=whatsapp,telegram
TELEGRAM_BOT_TOKEN=123456:ABC-isi-token-kamu
OWNER_TELEGRAM_ID=123456789
PARTNER_TELEGRAM_ID=
# true = abaikan pesan yang masuk saat bot mati
TELEGRAM_DROP_PENDING_UPDATES=false
```

Konfigurasi AI (9Router, Qwen, dll) tetap sama seperti sebelumnya.

## 3. Jalankan

```bash
git pull && npm install && npm start
```

Kalau berhasil, log menampilkan `[System] Platform aktif: WhatsApp + Telegram`,
lalu `Mantap! Bot Telegram (@nama_bot) sudah aktif.` dan `Mantap! Bot WhatsApp ...`.
Sesi WhatsApp lama (`auth_info_baileys/`) tetap dipakai, jadi tidak perlu scan QR ulang.
Telegram tidak butuh QR sama sekali.

## Cara kerja dua platform

- Tiap platform punya koneksi sendiri. Kalau WA putus/reconnect, Telegram tetap jalan, dan sebaliknya.
- Database, memori, mood, dan kehidupan Hina dipakai bersama. User WA dan user Telegram
  tetap dianggap orang yang berbeda (ID chat-nya beda).
- Reminder dan pesan proaktif otomatis dikirim lewat platform asal chat-nya.
- Owner bisa dikenali di dua platform: `OWNER_NUMBER`/`OWNER_LID` untuk WA,
  `OWNER_TELEGRAM_ID` untuk Telegram.

Kalau pakai pm2: `pm2 restart hina --update-env` setelah mengubah `.env`.

## Catatan

- **Owner** di Telegram dikenali hanya dari `OWNER_TELEGRAM_ID` (bukan nomor HP).
  Kalau kosong, perintah owner (`/project`, `/learn`, `/adult`, dll) tidak bisa dipakai.
- Chat ID tersimpan di database sebagai `<user_id>@telegram`, jadi tidak bentrok
  dengan data WhatsApp lama. Di perintah owner (mis. `/info`), angka polos dianggap
  LID WhatsApp selama WA aktif; untuk user Telegram tulis lengkap, mis. `/info 123456@telegram`
  (atau pakai namanya).
- Hanya chat pribadi yang dibalas; grup diabaikan (sama seperti di WhatsApp).
- Satu token hanya boleh dipakai satu proses. Kalau muncul error `409`, ada proses
  lain (mis. instance lama) yang masih jalan dengan token yang sama.
- Batas ukuran file yang bisa didownload bot Telegram: 20 MB.
- Fitur LeadFlow/human takeover berbasis nomor WhatsApp, jadi tidak berlaku di Telegram.
- Kalau `TELEGRAM_BOT_TOKEN` kosong, Telegram dilewati dan WA tetap jalan.
- Mau WA saja lagi: `BOT_PLATFORM=whatsapp` (atau hapus barisnya).
