// "Continue with Google" (Google Identity Services).
// Renders nothing unless VITE_GOOGLE_CLIENT_ID is set. If Google's script cannot load (blocked, offline) or Google refuses this
// web address, a short message is shown instead of a button that fails silently.
import React, { useEffect, useRef, useState } from 'react';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
declare global { interface Window { google?: any } }
const SRC = 'https://accounts.google.com/gsi/client';

const GoogleSignIn: React.FC<{ onCredential: (idToken: string) => void }> = ({ onCredential }) => {
  const box = useRef<HTMLDivElement>(null);
  // Keep the latest callback without re-initialising Google every time the parent re-renders.
  const cb = useRef(onCredential);
  cb.current = onCredential;
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!CLIENT_ID) return undefined;
    let dead = false;
    const init = () => {
      if (dead) return;
      if (!window.google?.accounts?.id || !box.current) { setProblem('Google sign-in could not load. Check your connection or use your email and password.'); return; }
      try {
        window.google.accounts.id.initialize({
          client_id: CLIENT_ID,
          callback: (r: { credential?: string }) => { if (r?.credential) cb.current(r.credential); else setProblem('Google did not return a sign-in. Please try again.'); },
        });
        box.current.innerHTML = '';
        window.google.accounts.id.renderButton(box.current, { theme: 'outline', size: 'large', width: 320, text: 'continue_with' });
      } catch { setProblem('Google sign-in is not available right now. Use your email and password.'); }
    };
    if (window.google?.accounts?.id) { init(); return () => { dead = true; }; }
    let s = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
    if (!s) { s = document.createElement('script'); s.src = SRC; s.async = true; s.defer = true; document.head.appendChild(s); }
    const onLoad = () => init();
    const onErr = () => { if (!dead) setProblem('Google sign-in could not load. Check your connection or use your email and password.'); };
    s.addEventListener('load', onLoad); s.addEventListener('error', onErr);
    return () => { dead = true; s?.removeEventListener('load', onLoad); s?.removeEventListener('error', onErr); };
  }, []);

  if (!CLIENT_ID) return null;
  return (
    <div className="mt-5">
      <div className="flex items-center gap-3 text-xs text-gray-400"><span className="flex-1 h-px bg-gray-200" />or<span className="flex-1 h-px bg-gray-200" /></div>
      <div ref={box} className="mt-4 flex justify-center" />
      {problem && <p className="mt-2 text-center text-xs text-red-600" role="alert">{problem}</p>}
    </div>
  );
};
export default GoogleSignIn;
