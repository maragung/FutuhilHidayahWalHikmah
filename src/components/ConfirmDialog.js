'use client';

import { useState, useRef, useEffect } from 'react';

/**
 * Modal konfirmasi dengan opsi verifikasi PIN.
 *
 * @param {Object}   props
 * @param {boolean}  props.open          - Tampilkan/sembunyikan modal
 * @param {Function} props.onClose       - Callback tutup modal
 * @param {Function} props.onConfirm     - Callback konfirmasi (menerima PIN jika requirePin=true)
 * @param {string}   [props.title]       - Judul dialog
 * @param {string}   [props.message]     - Pesan / isi dialog
 * @param {string}   [props.confirmText] - Label tombol konfirmasi
 * @param {string}   [props.cancelText]  - Label tombol batal
 * @param {string}   [props.variant]     - 'danger' | 'warning' | 'info'
 * @param {boolean}  [props.requirePin]  - Apakah perlu input PIN
 * @param {boolean}  [props.loading]     - Tampilkan loading state
 */
export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title = 'Konfirmasi',
  message = 'Apakah Anda yakin ingin melanjutkan?',
  confirmText = 'Ya, Lanjutkan',
  cancelText = 'Batal',
  variant = 'danger',
  requirePin = false,
  loading = false,
}) {
  const [pin, setPin] = useState('');
  const pinRef = useRef(null);
  const overlayRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (open) {
      setPin('');
      if (requirePin) {
        setTimeout(() => pinRef.current?.focus(), 100);
      }
    }
  }, [open, requirePin]);

  // Escape dipasang di level window agar tetap bekerja walau fokus
  // belum berada di dalam dialog (mis. sehabis klik tombol pembuka).
  useEffect(() => {
    if (!open) return undefined;
    const handleEscape = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [open, onClose]);

  // Fokuskan panel dialog saat terbuka agar interaksi keyboard langsung bekerja
  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  if (!open) return null;

  const variantColors = {
    danger: {
      bg: 'bg-rose-50', text: 'text-rose-700', btn: 'bg-rose-600 hover:bg-rose-700',
      iconColor: 'text-rose-600',
      iconPath: 'M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16',
    },
    warning: {
      bg: 'bg-amber-50', text: 'text-amber-700', btn: 'bg-amber-600 hover:bg-amber-700',
      iconColor: 'text-amber-600',
      iconPath: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
    },
    info: {
      bg: 'bg-sky-50', text: 'text-sky-700', btn: 'bg-sky-600 hover:bg-sky-700',
      iconColor: 'text-sky-600',
      iconPath: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    },
  };
  const v = variantColors[variant] || variantColors.danger;

  const handleConfirm = () => {
    if (requirePin && pin.length !== 6) return;
    onConfirm(requirePin ? pin : undefined);
  };

  // Escape ditangani listener window (lihat useEffect di atas);
  // handler ini hanya untuk Enter agar tidak ada handler Escape ganda.
  const handleKeyDown = (e) => {
    if (e.key === 'Enter') handleConfirm();
  };

  return (
    <div
      ref={overlayRef}
      className="modal-backdrop"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
      onKeyDown={handleKeyDown}
    >
      <div ref={panelRef} tabIndex={-1} className="modal-panel space-y-4" role="dialog" aria-modal="true" aria-label={title}>
        {/* Header */}
        <div className="flex items-center gap-3">
          <span className={`flex-shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-full ${v.bg}`} aria-hidden="true">
            <svg className={`w-6 h-6 ${v.iconColor}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={v.iconPath} />
            </svg>
          </span>
          <h3 className="text-lg font-bold text-slate-900">{title}</h3>
        </div>

        {/* Message */}
        <div className={`p-3 rounded-lg ${v.bg}`}>
          <p className={`text-sm ${v.text}`}>{message}</p>
        </div>

        {/* PIN Input */}
        {requirePin && (
          <div>
            <label htmlFor="confirm-pin" className="input-label">
              Masukkan PIN
            </label>
            <input
              ref={pinRef}
              id="confirm-pin"
              type="password"
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              className="input-field text-center text-xl tracking-[0.5em] font-mono"
              placeholder="••••••"
              disabled={loading}
              autoComplete="off"
            />
            <p className="help-text">6 digit angka</p>
          </div>
        )}

        {/* Actions */}
        <div className="flex gap-3 justify-end pt-2">
          <button
            onClick={onClose}
            disabled={loading}
            className="btn-secondary"
          >
            {cancelText}
          </button>
          <button
            onClick={handleConfirm}
            disabled={loading || (requirePin && pin.length !== 6)}
            className={`${v.btn} text-white font-medium py-2 px-4 rounded-lg transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2`}
          >
            {loading && (
              <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeDasharray="31.4 31.4" strokeLinecap="round" />
              </svg>
            )}
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
