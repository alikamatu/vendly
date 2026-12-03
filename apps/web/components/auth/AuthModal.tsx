'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import Modal from '../ui/Modal';
import { useAuthModal } from '@/lib/contexts/auth-modal-context';
import { Fingerprint } from 'lucide-react';
import Alert from '../ui/Alert';

const AuthTabs = dynamic(() => import('./auth-tabs'), { ssr: false });

export default function AuthModal() {
  const { isOpen, view, closeModal, message, onSuccess } = useAuthModal();

  if (!isOpen) return null;

  const handleComplete = () => {
    closeModal();
    if (onSuccess) onSuccess();
  };

  // For registration, we don't automatically close so the user can see the "Verify Email" instructions.
  // We'll let the success screen handle closing.

  return (
    <Modal isOpen={isOpen} onClose={closeModal} className="sm:max-w-[440px]">
      <div className="mb-4 flex flex-col items-center space-y-3 text-center">
        <div className="bg-secondary/10 text-secondary shadow-xs flex h-12 w-12 items-center justify-center rounded-2xl">
          <Fingerprint size={24} />
        </div>
        <div>
          <h2 className="text-foreground text-xl font-semibold tracking-tight">
            {view === 'login' ? 'Welcome back' : 'Create your account'}
          </h2>
          <p className="text-foreground/60 mt-1 text-xs leading-relaxed">
            {view === 'login'
              ? 'Sign in to access your store and checkout faster.'
              : 'Join Verndly to shop from verified young entrepreneurs or launch your store.'}
          </p>
        </div>
      </div>

      {message && <Alert variant="info" message={message} className="mb-4" />}

      <div>
        <AuthTabs defaultTab={view} onSuccess={handleComplete} />
      </div>

      <div className="mt-6 pt-2 text-center">
        <p className="text-foreground/40 text-[10px] font-medium">
          256-bit SSL Encrypted • Verndly Verified Platform
        </p>
      </div>
    </Modal>
  );
}
