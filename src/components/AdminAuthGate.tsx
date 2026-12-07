import type { User } from 'firebase/auth';
import { ArrowLeft, KeyRound, Lock, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AdminAuthGateProps {
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  onAdminSignIn: () => void;
  onSignOut: () => void;
  onSwitchToUser: () => void;
}

export function AdminAuthGate({
  user,
  authLoading,
  authError,
  onAdminSignIn,
  onSignOut,
  onSwitchToUser,
}: AdminAuthGateProps) {
  const isWrongAccount = Boolean(user);

  return (
    <div className="max-w-3xl mx-auto py-6 space-y-6">
      <div className="bg-white border border-[#BFDBFE] rounded-xl overflow-hidden">
        <div className="bg-[#1565C0] px-6 py-5 text-white flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-lg bg-[#FFC107] text-[#0F3D7A] shrink-0">
              {isWrongAccount ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">
                {isWrongAccount
                  ? 'Akun Anda Tidak Memiliki Izin Admin'
                  : 'Autentikasi Admin Diperlukan'}
              </h2>
              <p className="text-sm text-[#DBEAFE] mt-1 leading-relaxed">
                {isWrongAccount
                  ? `Akun ${user?.email || 'saat ini'} terdaftar sebagai pengguna standar. Dashboard Admin hanya dapat diakses oleh akun administrator terverifikasi.`
                  : 'Dashboard Admin mengelola vault produksi Firebase Firestore, scope privileged (admin:keys, read:billing), audit log terpusat, dan backup Google Drive.'}
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {authError && (
            <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
              {authError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-lg bg-[#F4F9FF] border border-[#DBEAFE]">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F3D7A]">
                <ShieldCheck className="w-4 h-4 text-[#1976D2]" />
                <span>Hak Akses Admin Vault</span>
              </div>
              <p className="text-xs text-[#4A6B94] mt-1.5 leading-relaxed">
                Sinkronisasi real-time ke Firebase Firestore, penerbitan kunci produksi penuh (hingga 100.000 req/min), pengelolaan scope kritis, serta backup Google Drive.
              </p>
            </div>

            <div className="p-4 rounded-lg bg-[#FFF8E1] border border-[#FFC107]">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F3D7A]">
                <KeyRound className="w-4 h-4 text-[#B45309]" />
                <span>Bukan Admin?</span>
              </div>
              <p className="text-xs text-[#1E3A5F] mt-1.5 leading-relaxed">
                Gunakan Dashboard User untuk membuat kunci API personal, menguji token Bearer di playground, dan melihat riwayat aktivitas tanpa akses admin.
              </p>
            </div>
          </div>

          <div className="pt-2 border-t border-[#DBEAFE] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onSwitchToUser}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#1565C0] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              Buka Dashboard User
            </button>

            <div className="flex flex-wrap items-center gap-3">
              {isWrongAccount ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#0F3D7A] bg-[#FFC107] hover:bg-[#FFA000] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-4 h-4" />
                  Keluar & Ganti Akun Admin
                </button>
              ) : (
                <GoogleSignInButton
                  onClick={onAdminSignIn}
                  loading={authLoading}
                  label="Sign in as Admin (Google)"
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
