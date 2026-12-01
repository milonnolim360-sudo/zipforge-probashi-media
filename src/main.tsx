import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const VERSION_STORAGE_KEY = 'probashi_app_version';
const RELOAD_GUARD_KEY = 'probashi_reloaded_for_version';

async function clearAppCachesAndReload(newVersion: string) {
  try {
    localStorage.setItem(VERSION_STORAGE_KEY, newVersion);
  } catch {
    // Ignore storage errors
  }

  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.includes('workbox') || k.includes('precache') || k.includes('probashi-pages'))
          .map((k) => caches.delete(k))
      );
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
  } catch {
    // Ignore cache/SW cleanup errors
  }

  try {
    const alreadyReloaded = sessionStorage.getItem(RELOAD_GUARD_KEY);
    if (alreadyReloaded !== newVersion) {
      sessionStorage.setItem(RELOAD_GUARD_KEY, newVersion);
      window.location.reload();
    }
  } catch {
    // Ignore reload errors
  }
}

async function checkForServerUpdate() {
  try {
    const res = await fetch(`/api/health?_t=${Date.now()}`, {cache: 'no-store'});
    if (!res.ok) return;
    const data = (await res.json()) as {version?: string};
    if (!data.version) return;

    const saved = localStorage.getItem(VERSION_STORAGE_KEY);
    if (!saved) {
      localStorage.setItem(VERSION_STORAGE_KEY, data.version);
      return;
    }
    if (saved !== data.version) {
      await clearAppCachesAndReload(data.version);
    }
  } catch {
    // Offline or transient network error
  }
}

if ('serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  if (import.meta.env.DEV) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/dev-sw.js?dev-sw', {scope: '/', type: 'classic'})
        .then((reg) => {
          reg.update().catch(() => {});
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              reg.update().catch(() => {});
              void checkForServerUpdate();
            }
          });
        })
        .catch(() => {});
      void checkForServerUpdate();
    });
  } else {
    const updateSW = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, reg) {
        if (!reg) return;
        setInterval(() => {
          reg.update().catch(() => {});
        }, 60 * 1000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
            void checkForServerUpdate();
          }
        });
      },
      onNeedRefresh() {
        void updateSW(true);
      },
    });
    window.addEventListener('load', () => {
      void checkForServerUpdate();
    });
  }
} else {
  window.addEventListener('load', () => {
    void checkForServerUpdate();
  });
}

createRoot(document.getElementById('root')!).render(<App />);

