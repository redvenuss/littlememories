# Little Memories

Perlu Node.js 20 atau lebih baru.

## Coba di komputer
    npm install
    npm run dev
Tanpa .env, data hanya tersimpan di browser itu (tidak sinkron antar perangkat).

## Pakai Supabase (bisa dibuka berdua)
1. Buat project di supabase.com.
2. Buka SQL Editor, jalankan supabase.sql (pilihan A sudah aktif).
3. Authentication > Users: buat akun Resa dan Syahrul, lalu matikan sign-up baru.
4. Salin .env.example menjadi .env, isi Project URL dan anon key.

## Hosting (Vercel atau Netlify)
Import repo, build command `npm run build`, output folder `dist`,
lalu isi tiga variabel VITE_ di pengaturan environment.

## Catatan
- Isi entry terkunci dienkripsi. Foto TIDAK: bucket foto publik, siapa pun yang punya link foto bisa membukanya.
- PIN yang lupa tidak bisa dipulihkan.
- Perubahan dari perangkat lain muncul setelah halaman dimuat ulang.
- Backup JSON tidak berisi file foto.
