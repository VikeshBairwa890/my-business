import React from 'react';
import { UserInfo } from '../../api';
import { UnifiedAuthPage } from './UnifiedAuthPage';

interface SignUpPageProps {
  onLogin: (token: string, user?: UserInfo) => Promise<void>;
  onNavigateToLogin: () => void;
}

export function SignUpPage({ onLogin, onNavigateToLogin }: SignUpPageProps) {
  return (
    <UnifiedAuthPage
      mode="signup"
      onModeChange={(nextMode) => {
        if (nextMode === 'login') onNavigateToLogin();
      }}
      onLogin={onLogin}
    />
  );
}
