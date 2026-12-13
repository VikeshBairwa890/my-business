import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppIcon } from '../../components/icons/AppIcon';
import { request, saveRememberedEmail, UserInfo } from '../../api';
import { RedirectingScreen } from '../../components/common/RedirectingScreen';
import { Colors } from '../../theme/colors';
import { showToast } from '../../context/ToastContext';
import { setGlobalLoading } from '../../context/LoaderContext';
import { requestGoogleAccessToken } from './googleAuth';

export type UnifiedAuthMode = 'login' | 'signup';

interface UnifiedAuthPageProps {
  mode: UnifiedAuthMode;
  onModeChange: (nextMode: UnifiedAuthMode) => void;
  onLogin: (token: string, user?: UserInfo) => Promise<void>;
  onNavigateToForgotPassword?: () => void;
}

const OTP_SECONDS = 30;
const MAX_OTP_SENDS = 3;

export function UnifiedAuthPage({
  mode,
  onModeChange,
  onLogin,
  onNavigateToForgotPassword,
}: UnifiedAuthPageProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width > 768;

  // Shared credentials
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Sign Up details
  const [name, setName] = useState('');
  const [organization, setOrganization] = useState('');
  const [phone, setPhone] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Sign Up OTP verification
  const [signUpStep, setSignUpStep] = useState<1 | 2>(1);
  const [otp, setOtp] = useState('');
  const [otpTimer, setOtpTimer] = useState(OTP_SECONDS);
  const [canResend, setCanResend] = useState(false);
  const [sendCount, setSendCount] = useState(0);

  // UI state
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [redirectTitle, setRedirectTitle] = useState('Welcome Back!');
  const [redirectSubtitle, setRedirectSubtitle] = useState('Opening your contractor workspace...');
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const scrollRef = useRef<ScrollView>(null);
  const nameRef = useRef<TextInput>(null);
  const orgRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmPasswordRef = useRef<TextInput>(null);
  const otpRef = useRef<TextInput>(null);

  useEffect(() => {
    saveRememberedEmail(null).catch(() => {});
  }, []);

  // Reset transient step state cleanly when toggling tabs
  function switchTab(nextMode: UnifiedAuthMode) {
    if (nextMode === mode || busy || googleBusy || isRedirecting) return;
    setSignUpStep(1);
    setOtp('');
    onModeChange(nextMode);
  }

  // 30-second countdown for Sign Up OTP validity & resend
  useEffect(() => {
    if (mode !== 'signup' || signUpStep !== 2 || otpTimer <= 0) return;
    const interval = setInterval(() => {
      setOtpTimer((prev) => {
        if (prev <= 1) {
          setCanResend(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [mode, signUpStep, otpTimer]);

  // Keyboard awareness
  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        setKeyboardVisible(true);
        const h = e.endCoordinates?.height;
        setKeyboardHeight(h && h > 0 ? h : 280);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setKeyboardVisible(false);
        setKeyboardHeight(0);
      }
    );

    let removeVpListener: (() => void) | undefined;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.visualViewport) {
      const onResize = () => {
        const winH = window.innerHeight;
        const vpH = window.visualViewport?.height || winH;
        const diff = winH - vpH;
        if (diff > 120) {
          setKeyboardVisible(true);
          setKeyboardHeight(diff);
        } else {
          setKeyboardVisible(false);
          setKeyboardHeight(0);
        }
      };
      window.visualViewport.addEventListener('resize', onResize);
      removeVpListener = () => window.visualViewport?.removeEventListener('resize', onResize);
    }

    return () => {
      showSub.remove();
      hideSub.remove();
      removeVpListener?.();
    };
  }, []);

  const handleFocus = (field: string, yOffset = 0) => {
    setFocusedField(field);
    if (yOffset > 0) {
      setTimeout(() => scrollRef.current?.scrollTo({ y: yOffset, animated: true }), 80);
      setTimeout(() => scrollRef.current?.scrollTo({ y: yOffset, animated: true }), 260);
    }
  };

  function setAuthError(message: string) {
    showToast(message, 'e');
  }

  async function handleGoogleAuth() {
    if (busy || googleBusy || isRedirecting) return;
    setGoogleBusy(true);
    let loaderActive = false;

    try {
      const accessToken = await requestGoogleAccessToken();
      setGlobalLoading(true, 'Signing in with Google');
      loaderActive = true;
      const result = await request(
        '/auth/google',
        null,
        {
          accessToken,
          organization: mode === 'signup' ? organization.trim() : undefined,
        },
        { loadingMessage: 'Signing in with Google' }
      );

      await onLogin(result.token, result.user);
      showToast(result.isNewUser ? 'Account created successfully!' : 'Signed in successfully!', 's');
    } catch (err: any) {
      setAuthError(err?.message || 'Google Sign-In failed. Please try again.');
      setIsRedirecting(false);
    } finally {
      if (loaderActive) {
        setGlobalLoading(false);
      }
      setGoogleBusy(false);
    }
  }

  async function handleSignIn() {
    if (busy || googleBusy || isRedirecting) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError('Please enter a valid email address');
      return;
    }
    if (!password) {
      setAuthError('Please enter your password');
      return;
    }

    setBusy(true);
    setGlobalLoading(true, 'Signing in');

    try {
      const result = await request(
        '/auth/login',
        null,
        { email: cleanEmail, password },
        { loadingMessage: 'Signing in' }
      );

      await onLogin(result.token, result.user);
      showToast('Welcome back!', 's');
    } catch (err: any) {
      setAuthError(err?.message || 'Invalid email or password.');
      setIsRedirecting(false);
    } finally {
      setGlobalLoading(false);
      setBusy(false);
    }
  }

  function validateSignUpFields(): boolean {
    const cleanName = name.trim();
    const cleanOrg = organization.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();
    const phoneDigits = cleanPhone.replace(/\D/g, '');

    if (!cleanName) {
      setAuthError('Please enter your full name');
      return false;
    }
    if (!cleanOrg) {
      setAuthError('Please enter your business or contractor firm name');
      return false;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError('Please enter a valid email address');
      return false;
    }
    if (cleanPhone && (cleanPhone.length > 13 || phoneDigits.length < 10 || phoneDigits.length > 13)) {
      setAuthError('Please enter a valid mobile number (10 to 13 characters)');
      return false;
    }
    if (password.length < 8) {
      setAuthError('Password must be at least 8 characters long');
      return false;
    }
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match');
      return false;
    }
    return true;
  }

  async function handleRequestSignUpOtp() {
    if (busy || googleBusy || isRedirecting) return;
    if (!validateSignUpFields()) return;

    const cleanEmail = email.trim().toLowerCase();
    setBusy(true);
    setGlobalLoading(true, 'Sending OTP');

    try {
      const res = await request(
        '/auth/register/request-otp',
        null,
        { email: cleanEmail },
        { loadingMessage: 'Sending OTP' }
      );
      setOtp('');
      setSignUpStep(2);
      setOtpTimer(res.expiresInSeconds || OTP_SECONDS);
      setCanResend(false);
      setSendCount(res.sendCount || 1);
      showToast(res.message || 'Verification code sent to your email', 's');
      setTimeout(() => otpRef.current?.focus(), 250);
    } catch (err: any) {
      setAuthError(err?.message || 'Unable to send verification code');
    } finally {
      setGlobalLoading(false);
      setBusy(false);
    }
  }

  async function handleResendOtp() {
    if (!canResend || busy || googleBusy || isRedirecting) return;
    setBusy(true);
    setGlobalLoading(true, 'Resending OTP');

    try {
      const res = await request(
        '/auth/register/request-otp',
        null,
        { email: email.trim().toLowerCase() },
        { loadingMessage: 'Resending OTP' }
      );
      setOtp('');
      setOtpTimer(res.expiresInSeconds || OTP_SECONDS);
      setCanResend(false);
      setSendCount(res.sendCount || sendCount + 1);
      showToast('New verification code sent to your email', 's');
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to resend verification code');
      if (err?.status === 403) {
        setSignUpStep(1);
      }
    } finally {
      setGlobalLoading(false);
      setBusy(false);
    }
  }

  async function handleCompleteSignUp() {
    if (busy || googleBusy || isRedirecting) return;
    if (!validateSignUpFields()) return;

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setAuthError('Please enter the 6-digit code sent to your email');
      return;
    }
    if (otpTimer === 0) {
      setAuthError('OTP expired (30s). Please tap Resend OTP for a new code.');
      return;
    }

    setBusy(true);
    setGlobalLoading(true, 'Verifying OTP');

    try {
      const result = await request(
        '/auth/register',
        null,
        {
          name: name.trim(),
          organization: organization.trim(),
          phone: phone.trim(),
          email: email.trim().toLowerCase(),
          password,
          otp: cleanOtp,
        },
        { loadingMessage: 'Verifying OTP' }
      );

      await onLogin(result.token, result.user);
      showToast('Account created successfully!', 's');
    } catch (err: any) {
      setAuthError(err?.message || 'Verification failed. Please check your OTP.');
      setIsRedirecting(false);
    } finally {
      setGlobalLoading(false);
      setBusy(false);
    }
  }

  if (isRedirecting) {
    return <RedirectingScreen title={redirectTitle} subtitle={redirectSubtitle} />;
  }

  const isSignUpOtpStep = mode === 'signup' && signUpStep === 2;

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.bgGlowTop} />
      <View style={styles.bgGlowBottom} />

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            styles.scrollContainer,
            isDesktop && styles.desktopScrollContainer,
            {
              paddingBottom:
                keyboardHeight > 0 ? keyboardHeight + 80 : keyboardVisible ? 300 : 48,
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.card, isDesktop && styles.desktopCard]}>
            <View style={styles.accentBar} />

            {/* Brand Header */}
            <View style={styles.brandContainer}>
              <View style={styles.logoBadge}>
                <AppIcon name="shield-checkmark" size={24} color="#FFFFFF" />
              </View>
              <View style={styles.brandTitleWrap}>
                <Text style={styles.brandName}>
                  Theka<Text style={styles.brandNameAccent}>Book</Text>
                </Text>
                <Text style={styles.brandTagline}>
                  Sites, Haziri & Contractor Hisab
                </Text>
              </View>
            </View>

            {/* Title & Subtitle */}
            <View style={styles.headerWrap}>
              <Text style={styles.title}>
                {mode === 'login'
                  ? 'Welcome Back'
                  : isSignUpOtpStep
                    ? 'Verify Your Email'
                    : 'Create Your Account'}
              </Text>
              <Text style={styles.subtitle}>
                {mode === 'login' ? (
                  'Sign in with Google or your registered email'
                ) : isSignUpOtpStep ? (
                  <>
                    Enter the 6-digit OTP sent to{' '}
                    <Text style={styles.emailHighlight}>{email.trim().toLowerCase()}</Text>
                  </>
                ) : (
                  'Start in 30 seconds with Google or Email OTP'
                )}
              </Text>
            </View>

            {/* Google Direct Auth (shown on Sign In and Sign Up Step 1) */}
            {!isSignUpOtpStep && (
              <>
                <Pressable
                  onPress={handleGoogleAuth}
                  disabled={busy || googleBusy}
                  style={({ pressed }) => [
                    styles.googleBtn,
                    (busy || googleBusy) && styles.btnDisabled,
                    pressed && styles.googleBtnPressed,
                  ]}
                >
                  {googleBusy ? (
                    <ActivityIndicator size="small" color={Colors.primary} />
                  ) : (
                    <AppIcon name="logo-google" size={18} color="#DB4437" />
                  )}
                  <Text style={styles.googleBtnText}>
                    {googleBusy
                      ? 'Connecting Google...'
                      : mode === 'login'
                        ? 'Continue with Google'
                        : 'Sign Up with Google (Gmail)'}
                  </Text>
                </Pressable>

                <View style={styles.dividerRow}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>OR WITH EMAIL</Text>
                  <View style={styles.dividerLine} />
                </View>
              </>
            )}

            {/* ================= LOGIN FORM ================= */}
            {mode === 'login' && (
              <>
                <View style={styles.formFields}>
                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>EMAIL ADDRESS</Text>
                    <Pressable
                      onPress={() => {
                        emailRef.current?.focus();
                        handleFocus('email', 40);
                      }}
                      style={[
                        styles.inputField,
                        focusedField === 'email' && styles.inputFieldFocused,
                      ]}
                    >
                      <View style={styles.inputIcon}>
                        <AppIcon
                          name="mail-outline"
                          size={18}
                          color={focusedField === 'email' ? Colors.accent : Colors.textSubtle}
                        />
                      </View>
                      <TextInput
                        ref={emailRef}
                        style={styles.textInput}
                        placeholder="contractor@gmail.com"
                        placeholderTextColor={Colors.textSubtle}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoComplete="off"
                        autoCorrect={false}
                        value={email}
                        onChangeText={setEmail}
                        onFocus={() => handleFocus('email', 40)}
                        onBlur={() => setFocusedField(null)}
                        returnKeyType="next"
                        onSubmitEditing={() => passwordRef.current?.focus()}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.inputGroup}>
                    <View style={styles.labelRow}>
                      <Text style={styles.inputLabel}>PASSWORD</Text>
                      {onNavigateToForgotPassword && (
                        <Pressable
                          onPress={onNavigateToForgotPassword}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Text style={styles.forgotPasswordLink}>Forgot Password?</Text>
                        </Pressable>
                      )}
                    </View>
                    <Pressable
                      onPress={() => {
                        passwordRef.current?.focus();
                        handleFocus('password', 120);
                      }}
                      style={[
                        styles.inputField,
                        focusedField === 'password' && styles.inputFieldFocused,
                      ]}
                    >
                      <View style={styles.inputIcon}>
                        <AppIcon
                          name="lock-closed-outline"
                          size={18}
                          color={focusedField === 'password' ? Colors.accent : Colors.textSubtle}
                        />
                      </View>
                      <TextInput
                        ref={passwordRef}
                        style={styles.textInput}
                        placeholder="Enter your password"
                        placeholderTextColor={Colors.textSubtle}
                        secureTextEntry={!showPassword}
                        autoCapitalize="none"
                        autoComplete="off"
                        autoCorrect={false}
                        value={password}
                        onChangeText={setPassword}
                        onFocus={() => handleFocus('password', 120)}
                        onBlur={() => setFocusedField(null)}
                        returnKeyType="go"
                        onSubmitEditing={handleSignIn}
                      />
                      <Pressable
                        onPress={() => setShowPassword(!showPassword)}
                        style={styles.eyeBtn}
                        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                      >
                        <AppIcon
                          name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                          size={19}
                          color={showPassword ? Colors.accent : Colors.textSubtle}
                        />
                      </Pressable>
                    </Pressable>
                  </View>
                </View>

                <Pressable
                  onPress={handleSignIn}
                  disabled={busy || googleBusy}
                  style={({ pressed }) => [
                    styles.submitBtn,
                    (busy || googleBusy) && styles.btnDisabled,
                    pressed && styles.submitBtnPressed,
                  ]}
                >
                  {busy ? (
                    <View style={styles.btnRow}>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                      <Text style={styles.submitBtnText}>Signing In...</Text>
                    </View>
                  ) : (
                    <View style={styles.btnRow}>
                      <Text style={styles.submitBtnText}>Sign In to Workspace</Text>
                      <AppIcon name="arrow-forward" size={18} color="#FFFFFF" />
                    </View>
                  )}
                </Pressable>
              </>
            )}

            {/* ================= SIGN UP STEP 1 ================= */}
            {mode === 'signup' && signUpStep === 1 && (
              <>
                <View style={styles.formFields}>
                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>FULL NAME</Text>
                    <Pressable
                      onPress={() => {
                        nameRef.current?.focus();
                        handleFocus('name', 20);
                      }}
                      style={[
                        styles.inputField,
                        focusedField === 'name' && styles.inputFieldFocused,
                      ]}
                    >
                      <View style={styles.inputIcon}>
                        <AppIcon
                          name="person-outline"
                          size={18}
                          color={focusedField === 'name' ? Colors.accent : Colors.textSubtle}
                        />
                      </View>
                      <TextInput
                        ref={nameRef}
                        style={styles.textInput}
                        placeholder="e.g. Rajesh Sharma"
                        placeholderTextColor={Colors.textSubtle}
                        autoCapitalize="words"
                        value={name}
                        onChangeText={setName}
                        onFocus={() => handleFocus('name', 20)}
                        onBlur={() => setFocusedField(null)}
                        returnKeyType="next"
                        onSubmitEditing={() => orgRef.current?.focus()}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>BUSINESS / FIRM NAME</Text>
                    <Pressable
                      onPress={() => {
                        orgRef.current?.focus();
                        handleFocus('org', 70);
                      }}
                      style={[
                        styles.inputField,
                        focusedField === 'org' && styles.inputFieldFocused,
                      ]}
                    >
                      <View style={styles.inputIcon}>
                        <AppIcon
                          name="business-outline"
                          size={18}
                          color={focusedField === 'org' ? Colors.accent : Colors.textSubtle}
                        />
                      </View>
                      <TextInput
                        ref={orgRef}
                        style={styles.textInput}
                        placeholder="e.g. Sharma Construction"
                        placeholderTextColor={Colors.textSubtle}
                        autoCapitalize="words"
                        value={organization}
                        onChangeText={setOrganization}
                        onFocus={() => handleFocus('org', 70)}
                        onBlur={() => setFocusedField(null)}
                        returnKeyType="next"
                        onSubmitEditing={() => phoneRef.current?.focus()}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>MOBILE NUMBER (OPTIONAL)</Text>
                    <Pressable
                      onPress={() => {
                        phoneRef.current?.focus();
                        handleFocus('phone', 120);
                      }}
                      style={[
                        styles.inputField,
                        focusedField === 'phone' && styles.inputFieldFocused,
                      ]}
                    >
                      <View style={styles.inputIcon}>
                        <AppIcon
                          name="call-outline"
                          size={18}
                          color={focusedField === 'phone' ? Colors.accent : Colors.textSubtle}
                        />
                      </View>
                      <TextInput
                        ref={phoneRef}
                        style={styles.textInput}
                        placeholder="Mobile number (e.g. +919876543210)"
                        placeholderTextColor={Colors.textSubtle}
                        keyboardType="phone-pad"
                        maxLength={13}
                        value={phone}
                        onChangeText={(val) => setPhone(val.replace(/[^\d+]/g, '').slice(0, 13))}
                        onFocus={() => handleFocus('phone', 120)}
                        onBlur={() => setFocusedField(null)}
                        returnKeyType="next"
                        onSubmitEditing={() => emailRef.current?.focus()}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>EMAIL ADDRESS</Text>
                    <Pressable
                      onPress={() => {
                        emailRef.current?.focus();
                        handleFocus('email', 170);
                      }}
                      style={[
                        styles.inputField,
                        focusedField === 'email' && styles.inputFieldFocused,
                      ]}
                    >
                      <View style={styles.inputIcon}>
                        <AppIcon
                          name="mail-outline"
                          size={18}
                          color={focusedField === 'email' ? Colors.accent : Colors.textSubtle}
                        />
                      </View>
                      <TextInput
                        ref={emailRef}
                        style={styles.textInput}
                        placeholder="contractor@gmail.com"
                        placeholderTextColor={Colors.textSubtle}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        value={email}
                        onChangeText={setEmail}
                        onFocus={() => handleFocus('email', 170)}
                        onBlur={() => setFocusedField(null)}
                        returnKeyType="next"
                        onSubmitEditing={() => passwordRef.current?.focus()}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.inputGroup}>
                    <View style={styles.labelRow}>
                      <Text style={styles.inputLabel}>CREATE PASSWORD</Text>
                      <View style={styles.charBadge}>
                        <Text style={styles.charBadgeText}>Min. 8 chars</Text>
                      </View>
                    </View>
                    <Pressable
                      onPress={() => {
                        passwordRef.current?.focus();
                        handleFocus('password', 240);
                      }}
                      style={[
                        styles.inputField,
                        focusedField === 'password' && styles.inputFieldFocused,
                      ]}
                    >
                      <View style={styles.inputIcon}>
                        <AppIcon
                          name="lock-closed-outline"
                          size={18}
                          color={focusedField === 'password' ? Colors.accent : Colors.textSubtle}
                        />
                      </View>
                      <TextInput
                        ref={passwordRef}
                        style={styles.textInput}
                        placeholder="Choose a strong password"
                        placeholderTextColor={Colors.textSubtle}
                        secureTextEntry={!showPassword}
                        autoCapitalize="none"
                        autoCorrect={false}
                        value={password}
                        onChangeText={setPassword}
                        onFocus={() => handleFocus('password', 240)}
                        onBlur={() => setFocusedField(null)}
                        returnKeyType="next"
                        onSubmitEditing={() => confirmPasswordRef.current?.focus()}
                      />
                      <Pressable
                        onPress={() => setShowPassword(!showPassword)}
                        style={styles.eyeBtn}
                        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                      >
                        <AppIcon
                          name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                          size={19}
                          color={showPassword ? Colors.accent : Colors.textSubtle}
                        />
                      </Pressable>
                    </Pressable>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>CONFIRM PASSWORD</Text>
                    <Pressable
                      onPress={() => {
                        confirmPasswordRef.current?.focus();
                        handleFocus('confirmPassword', 300);
                      }}
                      style={[
                        styles.inputField,
                        focusedField === 'confirmPassword' && styles.inputFieldFocused,
                        confirmPassword.length > 0 &&
                          password === confirmPassword &&
                          styles.inputFieldSuccess,
                      ]}
                    >
                      <View style={styles.inputIcon}>
                        <AppIcon
                          name="checkmark-circle-outline"
                          size={18}
                          color={
                            confirmPassword.length > 0 && password === confirmPassword
                              ? Colors.success
                              : focusedField === 'confirmPassword'
                                ? Colors.accent
                                : Colors.textSubtle
                          }
                        />
                      </View>
                      <TextInput
                        ref={confirmPasswordRef}
                        style={styles.textInput}
                        placeholder="Re-enter your password"
                        placeholderTextColor={Colors.textSubtle}
                        secureTextEntry={!showPassword}
                        autoCapitalize="none"
                        autoCorrect={false}
                        value={confirmPassword}
                        onChangeText={setConfirmPassword}
                        onFocus={() => handleFocus('confirmPassword', 300)}
                        onBlur={() => setFocusedField(null)}
                        returnKeyType="done"
                        onSubmitEditing={handleRequestSignUpOtp}
                      />
                    </Pressable>
                  </View>
                </View>

                <Pressable
                  onPress={handleRequestSignUpOtp}
                  disabled={busy || googleBusy}
                  style={({ pressed }) => [
                    styles.submitBtn,
                    (busy || googleBusy) && styles.btnDisabled,
                    pressed && styles.submitBtnPressed,
                  ]}
                >
                  {busy ? (
                    <View style={styles.btnRow}>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                      <Text style={styles.submitBtnText}>Sending Email OTP...</Text>
                    </View>
                  ) : (
                    <View style={styles.btnRow}>
                      <Text style={styles.submitBtnText}>Send Verification OTP</Text>
                      <AppIcon name="arrow-forward" size={18} color="#FFFFFF" />
                    </View>
                  )}
                </Pressable>
              </>
            )}

            {/* ================= SIGN UP STEP 2 (EMAIL OTP) ================= */}
            {isSignUpOtpStep && (
              <>
                <View style={styles.otpInfoBanner}>
                  <View style={styles.otpBadgeRow}>
                    <View style={styles.attemptBadge}>
                      <AppIcon name="mail-open-outline" size={13} color={Colors.primary} />
                      <Text style={styles.attemptBadgeText}>
                        Attempt {Math.min(sendCount, MAX_OTP_SENDS)} of {MAX_OTP_SENDS}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.timerBadge,
                        otpTimer === 0 && styles.timerBadgeExpired,
                      ]}
                    >
                      <AppIcon
                        name="time-outline"
                        size={13}
                        color={otpTimer === 0 ? Colors.danger : Colors.success}
                      />
                      <Text
                        style={[
                          styles.timerBadgeText,
                          otpTimer === 0 && styles.timerBadgeTextExpired,
                        ]}
                      >
                        {otpTimer > 0 ? `Valid ${otpTimer}s` : 'Expired'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.otpHintText}>
                    {sendCount >= MAX_OTP_SENDS
                      ? 'This is your final (3rd) OTP attempt. Exceeding 3 sends will block this email ID.'
                      : 'Check your email inbox (and Spam folder). Code expires in 30 seconds.'}
                  </Text>
                </View>

                <View style={styles.formFields}>
                  <View style={styles.inputGroup}>
                    <View style={styles.labelRow}>
                      <Text style={styles.inputLabel}>6-DIGIT EMAIL OTP</Text>
                      <Pressable
                        onPress={() => setSignUpStep(1)}
                      >
                        <Text style={styles.changeEmailLink}>Edit Email</Text>
                      </Pressable>
                    </View>
                    <Pressable
                      onPress={() => {
                        otpRef.current?.focus();
                        handleFocus('otp', 40);
                      }}
                      style={[
                        styles.inputField,
                        focusedField === 'otp' && styles.inputFieldFocused,
                      ]}
                    >
                      <View style={styles.inputIcon}>
                        <AppIcon
                          name="keypad-outline"
                          size={18}
                          color={focusedField === 'otp' ? Colors.accent : Colors.textSubtle}
                        />
                      </View>
                      <TextInput
                        ref={otpRef}
                        style={[styles.textInput, styles.otpTextInput]}
                        placeholder="••••••"
                        placeholderTextColor={Colors.textSubtle}
                        keyboardType="number-pad"
                        maxLength={6}
                        value={otp}
                        onChangeText={(val) => setOtp(val.replace(/\D/g, ''))}
                        onFocus={() => handleFocus('otp', 40)}
                        onBlur={() => setFocusedField(null)}
                        returnKeyType="done"
                        onSubmitEditing={handleCompleteSignUp}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.resendRow}>
                    {canResend ? (
                      <Pressable onPress={handleResendOtp} disabled={busy}>
                        <Text style={styles.resendActiveText}>Resend OTP Code</Text>
                      </Pressable>
                    ) : (
                      <Text style={styles.resendTimerText}>
                        Resend OTP in <Text style={styles.timerBold}>{otpTimer}s</Text>
                      </Text>
                    )}
                  </View>
                </View>

                <Pressable
                  onPress={handleCompleteSignUp}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.submitBtn,
                    busy && styles.btnDisabled,
                    pressed && styles.submitBtnPressed,
                  ]}
                >
                  {busy ? (
                    <View style={styles.btnRow}>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                      <Text style={styles.submitBtnText}>Verifying OTP...</Text>
                    </View>
                  ) : (
                    <View style={styles.btnRow}>
                      <Text style={styles.submitBtnText}>Verify & Create Account</Text>
                      <AppIcon name="checkmark-circle" size={18} color="#FFFFFF" />
                    </View>
                  )}
                </Pressable>
              </>
            )}

            {/* Switch Link between Sign In & Create Account */}
            <Pressable
              onPress={() => switchTab(mode === 'login' ? 'signup' : 'login')}
              style={styles.switchRow}
            >
              <Text style={styles.switchText}>
                {mode === 'login' ? (
                  <>
                    Don't have an account?{' '}
                    <Text style={styles.switchLink}>Create Contractor Account</Text>
                  </>
                ) : (
                  <>
                    Already have an account?{' '}
                    <Text style={styles.switchLink}>Sign In</Text>
                  </>
                )}
              </Text>
            </Pressable>

            {/* Trust Badge */}
            <View style={styles.trustBadge}>
              <AppIcon name="shield-checkmark" size={13} color={Colors.success} />
              <Text style={styles.trustBadgeText}>
                100% Safe & Secure • Encrypted Contractor Cloud
              </Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
    position: 'relative',
  },
  bgGlowTop: {
    position: 'absolute',
    top: -80,
    right: -50,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: '#DBEAFE',
    opacity: 0.6,
    pointerEvents: 'none',
  },
  bgGlowBottom: {
    position: 'absolute',
    bottom: -80,
    left: -50,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: '#DBEAFE',
    opacity: 0.5,
    pointerEvents: 'none',
  },
  keyboardView: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
    alignItems: 'center',
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 48,
  },
  desktopScrollContainer: {
    paddingVertical: 40,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 22,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 14,
    overflow: 'hidden',
    position: 'relative',
    ...Platform.select({
      web: {
        boxShadow: '0 8px 30px rgba(15, 40, 81, 0.08)',
      },
      default: {
        elevation: 4,
        shadowColor: Colors.shadowColor,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 16,
      },
    }),
  },
  desktopCard: {
    maxWidth: 440,
    paddingHorizontal: 28,
  },
  accentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: Colors.accent,
  },
  brandContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingTop: 2,
  },
  logoBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitleWrap: {
    alignItems: 'flex-start',
  },
  brandName: {
    fontSize: 21,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.4,
  },
  brandNameAccent: {
    color: Colors.accent,
  },
  brandTagline: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  headerWrap: {
    alignItems: 'center',
    gap: 4,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 12.5,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 17,
  },
  emailHighlight: {
    color: Colors.accent,
    fontWeight: '700',
  },
  googleBtn: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  googleBtnPressed: {
    backgroundColor: '#F8FAFC',
  },
  googleBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: Colors.border,
  },
  dividerText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: Colors.textSubtle,
    letterSpacing: 0.6,
  },
  formFields: {
    gap: 12,
  },
  inputGroup: {
    gap: 5,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  inputLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: Colors.textSecondary,
    letterSpacing: 0.6,
  },
  forgotPasswordLink: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.accent,
  },
  changeEmailLink: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.accent,
  },
  charBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  charBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.textMuted,
  },
  inputField: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderRadius: 12,
    height: 46,
    paddingHorizontal: 12,
  },
  inputFieldFocused: {
    borderColor: Colors.accent,
    backgroundColor: '#FFFFFF',
  },
  inputFieldSuccess: {
    borderColor: Colors.success,
    backgroundColor: '#F0FDF4',
  },
  inputIcon: {
    marginRight: 9,
  },
  textInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    color: Colors.textPrimary,
    paddingVertical: 0,
    ...Platform.select({
      web: { outlineStyle: 'none' } as any,
    }),
  },
  otpTextInput: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 8,
    textAlign: 'center',
  },
  eyeBtn: {
    padding: 4,
    marginLeft: 4,
  },
  otpInfoBanner: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  otpBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  attemptBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  attemptBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.primary,
  },
  timerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.successLight,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  timerBadgeExpired: {
    backgroundColor: Colors.dangerLight,
  },
  timerBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.success,
  },
  timerBadgeTextExpired: {
    color: Colors.danger,
  },
  otpHintText: {
    fontSize: 11.5,
    color: Colors.textSecondary,
    lineHeight: 16,
  },
  resendRow: {
    alignItems: 'center',
    paddingVertical: 2,
  },
  resendTimerText: {
    fontSize: 12.5,
    color: Colors.textMuted,
    fontWeight: '500',
  },
  timerBold: {
    color: Colors.textPrimary,
    fontWeight: '800',
  },
  resendActiveText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.accent,
  },
  submitBtn: {
    height: 48,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  submitBtnPressed: {
    backgroundColor: Colors.primaryDark,
  },
  btnDisabled: {
    opacity: 0.65,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  submitBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  switchRow: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  switchText: {
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  switchLink: {
    color: Colors.accent,
    fontWeight: '700',
  },
  trustBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 4,
  },
  trustBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
  },
});
