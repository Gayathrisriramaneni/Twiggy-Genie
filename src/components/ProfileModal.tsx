import React, { useEffect } from 'react';
import {
  X,
  User,
  Mail,
  MapPin,
  ShieldAlert,
  Utensils,
  Wallet,
  LogOut,
  RefreshCw,
  ShoppingBag,
  Cloud,
} from 'lucide-react';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: any;
  isGoogleSynced: boolean;
  isDemoAccount: boolean;
  orderCount: number;
  onSwitchAccount: () => void;
  onSignOut: () => void;
}

export default function ProfileModal({
  isOpen,
  onClose,
  profile,
  isGoogleSynced,
  isDemoAccount,
  orderCount,
  onSwitchAccount,
  onSignOut,
}: ProfileModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const displayName = profile?.name || 'Twiggy User';
  const email = profile?.email || 'No email set';
  const allergens: string[] = Array.isArray(profile?.allergens) ? profile.allergens : [];
  const initial = displayName.trim().charAt(0).toUpperCase() || 'U';

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto overscroll-contain"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90vh] flex flex-col bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <User className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold text-slate-100">My Profile</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 p-1 rounded-lg transition-colors"
            aria-label="Close profile"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-5 space-y-5">
          {/* Identity Card */}
          <div className="flex items-center space-x-4 bg-slate-950/70 border border-slate-800 rounded-xl p-4">
            <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold text-lg shrink-0">
              {initial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-base font-bold text-slate-100 truncate">{displayName}</div>
              <div className="flex items-center space-x-1.5 text-xs text-slate-400 mt-0.5 truncate">
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{email}</span>
              </div>
              <div className="mt-1.5 flex items-center space-x-1.5 text-[11px] font-medium">
                {isGoogleSynced ? (
                  <span className="inline-flex items-center space-x-1 text-emerald-400">
                    <Cloud className="w-3.5 h-3.5" />
                    <span>Google Cloud Sync</span>
                  </span>
                ) : isDemoAccount ? (
                  <span className="text-amber-300">Demo Account</span>
                ) : (
                  <span className="text-slate-400">Email Account</span>
                )}
              </div>
            </div>
          </div>

          {/* Account & Guardrail Details */}
          <div className="bg-slate-950/50 border border-slate-800 rounded-xl divide-y divide-slate-800/80 text-sm">
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-slate-400 flex items-center space-x-2">
                <Utensils className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Dietary Preference</span>
              </span>
              <span className="text-emerald-400 font-semibold capitalize">
                {profile?.diet || 'veg'}
              </span>
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-slate-400 flex items-center space-x-2 shrink-0">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                <span>Allergens Blocked</span>
              </span>
              <span className="text-rose-400 font-medium text-right">
                {allergens.length > 0 ? allergens.join(', ') : 'None'}
              </span>
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-slate-400 flex items-center space-x-2">
                <Wallet className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Budget Limit</span>
              </span>
              <span className="text-slate-100 font-semibold">₹{profile?.budget ?? 500}</span>
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-slate-400 flex items-center space-x-2">
                <ShoppingBag className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Total Orders</span>
              </span>
              <span className="text-slate-100 font-semibold">{orderCount}</span>
            </div>

            <div className="px-4 py-3 flex items-start justify-between gap-3">
              <span className="text-slate-400 flex items-center space-x-2 shrink-0 pt-0.5">
                <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Delivery</span>
              </span>
              <div className="text-right min-w-0">
                <div className="text-slate-100 font-medium">{profile?.city || 'Bengaluru'}</div>
                <div className="text-xs text-slate-400 break-words mt-0.5">
                  {profile?.address || `100 MG Road, ${profile?.city || 'Bengaluru'}`}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 px-6 py-4 border-t border-slate-800 bg-slate-900 flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              onSwitchAccount();
            }}
            className="flex-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold py-2.5 px-4 rounded-xl text-sm flex items-center justify-center space-x-2 transition-all"
          >
            <RefreshCw className="w-4 h-4 text-emerald-400" />
            <span>Switch Account</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onSignOut();
            }}
            className="flex-1 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 font-semibold py-2.5 px-4 rounded-xl text-sm flex items-center justify-center space-x-2 transition-all"
          >
            <LogOut className="w-4 h-4" />
            <span>Log Out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
