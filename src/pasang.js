/* Layar penuh di iPhone. Safari iPhone tidak menyediakan layar penuh untuk halaman web; satu-satunya cara menghilangkan bilah URL
   adalah memasang game ke Layar Utama (manifest.webmanifest dan meta apple-mobile-web-app di index.html). Di sini panduannya.
   iOS 26 membuka semua ikon Layar Utama sebagai aplikasi; iOS 18 ke bawah hanya kalau ada tanda itu, dan tandanya dibaca saat ikon dibuat,
   jadi ikon lama harus dihapus lalu dipasang ulang. */
const SHARE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 6.5L12 3l4 3.5M7 10H5v11h14V10h-2"/></svg>', PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM12 8v8M8 12h8"/></svg>';
export const iphone = /iPhone|iPod/.test(navigator.userAgent);
export const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

let box = null;
export function guide() {
  if (!box) {
    const inApp = /FBAN|FBAV|Instagram|Line\/|TikTok|musical_ly/i.test(navigator.userAgent);
    box = document.createElement('div'); box.id = 'pasang'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'pasangJ');
    box.innerHTML = `<div class="in"><b id="pasangJ">Main layar penuh di iPhone</b><p>Safari tidak bisa menyembunyikan bilah alamat. Pasang game ini di Layar Utama, lalu buka dari ikonnya.</p><ol>${inApp ? '<li><span>Buka halaman ini di <b>Safari</b> dulu</span></li>' : ''}<li><span>Ketuk tombol <b>Bagikan</b></span>${SHARE}</li><li><span>Gulir, pilih <b>Tambah ke Layar Utama</b></span>${PLUS}</li><li><span>Ketuk <b>Tambah</b>, lalu buka ikon <b>Sepeda Madiun</b></span></li></ol><p>Masih muncul bilah alamat? Hapus ikon lama, lalu pasang ulang.</p><button type="button">Mengerti</button></div>`;
    const close = () => box.classList.remove('open'); box.querySelector('button').onclick = close; box.addEventListener('click', e => { if (e.target === box) close(); });
    addEventListener('keydown', e => { if (e.key === 'Escape') close(); }); document.body.append(box);
  }
  box.classList.add('open'); box.querySelector('button').focus();
}

// sekali saja, saat pemain iPhone keluar dari lobi untuk pertama kali
export function hint(toast) {
  const K = 'madiun_pasang', seen = () => { try { return localStorage.getItem(K); } catch (_) { return 1; } };
  if (!iphone || installed() || seen()) return;
  let was = document.body.classList.contains('lobi');
  const o = new MutationObserver(() => { const on = document.body.classList.contains('lobi'); if (was && !on) { o.disconnect(); try { localStorage.setItem(K, '1'); } catch (_) {} setTimeout(() => toast('Mau layar penuh tanpa bilah alamat? Buka Menu, lalu pilih Layar penuh.', 8000), 9000);      // sesudah petunjuk cara mengayuh
    } was = on; });
  o.observe(document.body, { attributeFilter: ['class'] });
}
