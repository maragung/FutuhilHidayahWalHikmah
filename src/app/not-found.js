import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="min-h-[70vh] flex items-center justify-center bg-gradient-to-br from-slate-50 via-white to-primary-50 px-4">
      <div className="max-w-md w-full text-center">
        <div className="text-8xl sm:text-9xl font-extrabold leading-none mb-4 bg-gradient-to-br from-primary-500 to-primary-800 bg-clip-text text-transparent">404</div>
        <h1 className="text-2xl font-bold text-slate-900 mb-2">
          Halaman Tidak Ditemukan
        </h1>
        <p className="text-slate-500 mb-8">
          Halaman yang Anda cari tidak ada atau telah dipindahkan.
        </p>
        <Link
          href="/"
          className="btn-primary inline-flex items-center justify-center gap-2 px-6 py-2.5"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          Kembali ke Beranda
        </Link>
      </div>
    </div>
  );
}
