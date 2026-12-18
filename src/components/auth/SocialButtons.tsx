"use client";

/** Boutons Google + Facebook, partagés par la connexion et l'inscription. */
export function SocialButtons({
  onGoogle,
  onFacebook,
  disabled,
}: {
  onGoogle: () => void;
  onFacebook: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <button type="button" onClick={onGoogle} disabled={disabled} className="btn-outline h-14 w-full px-3 text-base transition hover:bg-white disabled:opacity-50">
        <svg aria-hidden className="size-5" viewBox="0 0 24 24">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
        </svg>
        Google
      </button>
      <button
        type="button"
        onClick={onFacebook}
        disabled={disabled}
        className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-[30px] bg-[#1877F2] px-3 text-base font-bold text-white transition hover:brightness-110 active:translate-y-px disabled:opacity-50"
      >
        <svg aria-hidden className="size-5" viewBox="0 0 24 24" fill="currentColor">
          <path d="M24 12.07C24 5.41 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.04V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.5 0-1.96.93-1.96 1.89v2.26h3.32l-.53 3.5h-2.8V24C19.62 23.1 24 18.1 24 12.07z" />
        </svg>
        Facebook
      </button>
    </div>
  );
}
