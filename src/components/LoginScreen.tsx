import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, MessageCircle, ShieldCheck, Video } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { Tilt3DCard } from './Tilt3DCard';

interface LoginScreenProps {
  onGoogleLogin: () => Promise<void>;
  errorMessage?: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onGoogleLogin,
  errorMessage,
}) => {
  const [signingIn, setSigningIn] = useState(false);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await onGoogleLogin();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#eef2f7] dark:bg-slate-950 flex flex-col justify-between">
      <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 shrink-0">
          <img
            src="/src/assets/images/brand_logo_3d_1795709289555.jpg"
            alt="Probashi Media"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-xl object-cover shadow-md"
          />
          <span className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            Probashi Media
          </span>
        </div>
        <PWAInstallButton compactMobile />
      </header>

      <main className="w-full max-w-6xl mx-auto px-6 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-6"
        >
          <p className="text-sm font-semibold text-[#0866FF] tracking-tight">
            Global 3D Social & Real-Time Messenger
          </p>
          <h1
            style={{ textWrap: 'balance' }}
            className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.12]"
          >
            Share real moments, videos, and live chats anywhere.
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
            Connect with friends and community on Probashi Media. Post photos, stream uploaded
            videos, share 24-hour stories, and message in real time inside a sculpted 3D interface.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="card-3d rounded-2xl p-4">
              <Video className="w-5 h-5 text-[#0866FF]" />
              <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                Video & Photo Posts
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Upload direct from phone
              </p>
            </div>
            <div className="card-3d rounded-2xl p-4">
              <MessageCircle className="w-5 h-5 text-[#0866FF]" />
              <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                Live Messenger
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Instant chat & media
              </p>
            </div>
            <div className="card-3d rounded-2xl p-4">
              <ShieldCheck className="w-5 h-5 text-[#0866FF]" />
              <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                Installable App
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Home-screen PWA ready
              </p>
            </div>
          </div>

          {errorMessage && (
            <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-4 py-3 text-sm text-red-700 dark:text-red-300">
              {errorMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={handleLogin}
              disabled={signingIn}
              className="btn-3d-primary inline-flex items-center justify-center gap-3 rounded-2xl px-7 py-3.5 text-base font-bold text-white min-h-[48px] disabled:opacity-60"
            >
              <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
              <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1], delay: 0.08 }}
        >
          <Tilt3DCard intensity={7} className="card-3d rounded-3xl p-3 sm:p-4">
            <div className="relative overflow-hidden rounded-2xl aspect-[16/10] bg-gradient-to-br from-slate-100 to-blue-50 dark:from-slate-800 dark:to-slate-900">
              <img
                src="/src/assets/images/welcome_hero_3d_1795709289565.jpg"
                alt="Probashi Media 3D social feed and Messenger preview"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </Tilt3DCard>
        </motion.div>
      </main>

      <footer className="w-full max-w-6xl mx-auto px-6 py-5 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
        <span>Probashi Media</span>
        <span>Real-time Social & Messenger</span>
      </footer>
    </div>
  );
};
