import React from 'react';
import { UserInfo } from '../../api';
import { UnifiedAuthPage } from './UnifiedAuthPage';

interface LoginPageProps {
  onLogin: (token: string, user?: UserInfo) => Promise<void>;
  onNavigateToSignUp: () => void;
  onNavigateToForgotPassword?: () => void;
}

export function LoginPage({
  onLogin,
  onNavigateToSignUp,
  onNavigateToForgotPassword,
}: LoginPageProps) {
  return (
    <UnifiedAuthPage
      mode="login"
      onModeChange={(nextMode) => {
        if (nextMode === 'signup') onNavigateToSignUp();
      }}
      onLogin={onLogin}
      onNavigateToForgotPassword={onNavigateToForgotPassword}
    />
  );
}
