export default function Loading() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="flex flex-col items-center gap-3">
        <div className="relative w-10 h-10">
          <div className="absolute inset-0 rounded-full bg-primary-500/20 animate-ping" aria-hidden="true"></div>
          <div className="relative w-10 h-10 border-[3px] border-primary-100 border-t-primary-600 rounded-full animate-spin" role="status" aria-label="Memuat" />
        </div>
        <p className="text-sm text-slate-400 font-medium">Memuat data...</p>
      </div>
    </div>
  );
}
