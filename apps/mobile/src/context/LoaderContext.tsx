import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Easing,
  Platform,
} from 'react-native';
import { AppIcon } from '../components/icons/AppIcon';

export interface LoaderContextType {
  loading: boolean;
  setLoading: (isLoading: boolean, message?: string) => void;
}

const LoaderContext = createContext<LoaderContextType>({
  loading: false,
  setLoading: () => {},
});

let activeRequestsCount = 0;
let globalLoaderRef: ((isLoading: boolean, message?: string) => void) | null = null;

/**
 * Global boolean API loader controller (works inside or outside React components).
 * Usage:
 *   setGlobalLoading(true);
 *   try { ... } catch { ... } finally { setGlobalLoading(false); }
 */
export function setGlobalLoading(isLoading: boolean, message?: string): void {
  if (isLoading) {
    activeRequestsCount += 1;
  } else {
    activeRequestsCount = Math.max(0, activeRequestsCount - 1);
  }

  if (globalLoaderRef) {
    globalLoaderRef(activeRequestsCount > 0, message);
  }
}

export function resetGlobalLoading(): void {
  activeRequestsCount = 0;
  if (globalLoaderRef) {
    globalLoaderRef(false);
  }
}

export function useLoader(): LoaderContextType {
  return useContext(LoaderContext);
}

function AnimatedGlobalSpinner({ message }: { message: string }) {
  const rotateAnim = useRef(new Animated.Value(0)).current;
  const reverseRotateAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0.95)).current;
  const dot1 = useRef(new Animated.Value(0)).current;
  const dot2 = useRef(new Animated.Value(0)).current;
  const dot3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const useNative = Platform.OS !== 'web';

    const spinLoop = Animated.loop(
      Animated.timing(rotateAnim, {
        toValue: 1,
        duration: 1100,
        easing: Easing.linear,
        useNativeDriver: useNative,
      })
    );

    const reverseSpinLoop = Animated.loop(
      Animated.timing(reverseRotateAnim, {
        toValue: 1,
        duration: 1700,
        easing: Easing.linear,
        useNativeDriver: useNative,
      })
    );

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.14,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: useNative,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0.94,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: useNative,
        }),
      ])
    );

    const makeBounce = (anim: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, {
            toValue: -5,
            duration: 240,
            easing: Easing.out(Easing.quad),
            useNativeDriver: useNative,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: 240,
            easing: Easing.in(Easing.quad),
            useNativeDriver: useNative,
          }),
          Animated.delay(450 - delay),
        ])
      );

    const d1 = makeBounce(dot1, 0);
    const d2 = makeBounce(dot2, 130);
    const d3 = makeBounce(dot3, 260);

    spinLoop.start();
    reverseSpinLoop.start();
    pulseLoop.start();
    d1.start();
    d2.start();
    d3.start();

    return () => {
      spinLoop.stop();
      reverseSpinLoop.stop();
      pulseLoop.stop();
      d1.stop();
      d2.stop();
      d3.stop();
    };
  }, [rotateAnim, reverseRotateAnim, pulseAnim, dot1, dot2, dot3]);

  const spin = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const reverseSpin = reverseRotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['360deg', '0deg'],
  });

  return (
    <View style={styles.spinnerWrap}>
      <View style={styles.ringsStage}>
        {/* Soft Pulsing Aura */}
        <Animated.View
          style={[
            styles.glowAura,
            { transform: [{ scale: pulseAnim }] },
          ]}
        />

        {/* Big Outer Rotating Ring */}
        <Animated.View
          style={[
            styles.outerRing,
            { transform: [{ rotate: spin }] },
          ]}
        />

        {/* Counter-Rotating Inner Accent Ring */}
        <Animated.View
          style={[
            styles.innerRing,
            { transform: [{ rotate: reverseSpin }] },
          ]}
        />

        {/* Center Emblem */}
        <Animated.View
          style={[
            styles.centerCore,
            { transform: [{ scale: pulseAnim }] },
          ]}
        >
          <AppIcon name="shield-checkmark" size={24} color="#FFFFFF" />
        </Animated.View>
      </View>

      <View style={styles.labelRow}>
        <Text style={styles.text}>{message}</Text>
        <View style={styles.dotsRow}>
          <Animated.View style={[styles.dot, { transform: [{ translateY: dot1 }] }]} />
          <Animated.View style={[styles.dot, { transform: [{ translateY: dot2 }] }]} />
          <Animated.View style={[styles.dot, { transform: [{ translateY: dot3 }] }]} />
        </View>
      </View>
    </View>
  );
}

export function LoaderProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoadingState] = useState(activeRequestsCount > 0);
  const [message, setMessage] = useState('Please wait');

  const handleSetLoading = useCallback((isLoading: boolean, msg?: string) => {
    if (isLoading) {
      const clean = msg && msg.trim() ? msg.trim().replace(/\.+$/, '') : 'Please wait';
      setMessage(clean);
      setLoadingState(true);
    } else {
      setLoadingState(false);
      setMessage('Please wait');
    }
  }, []);

  useEffect(() => {
    globalLoaderRef = handleSetLoading;
    setLoadingState(activeRequestsCount > 0);
    return () => {
      globalLoaderRef = null;
    };
  }, [handleSetLoading]);

  // Prevent keyboard Enter/Space repeats on Web while an API call is in flight
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !loading) return;
    const blockInteraction = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', blockInteraction, true);
    return () => window.removeEventListener('keydown', blockInteraction, true);
  }, [loading]);

  return (
    <LoaderContext.Provider value={{ loading, setLoading: setGlobalLoading }}>
      {children}
      {loading && (
        <View
          style={styles.overlay}
          pointerEvents="auto"
          accessibilityViewIsModal
          accessibilityLiveRegion="polite"
        >
          <AnimatedGlobalSpinner message={message} />
        </View>
      )}
    </LoaderContext.Provider>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as any,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999990,
    elevation: 9990,
    ...(Platform.OS === 'web' ? ({ cursor: 'wait', backdropFilter: 'blur(3px)' } as any) : {}),
  },
  spinnerWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  ringsStage: {
    width: 96,
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  glowAura: {
    position: 'absolute',
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: 'rgba(37, 99, 235, 0.28)',
  },
  outerRing: {
    position: 'absolute',
    width: 82,
    height: 82,
    borderRadius: 41,
    borderWidth: 4,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderTopColor: '#3B82F6',
    borderRightColor: '#60A5FA',
  },
  innerRing: {
    position: 'absolute',
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 3,
    borderColor: 'transparent',
    borderBottomColor: '#F59E0B',
    borderLeftColor: '#34D399',
  },
  centerCore: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      web: { boxShadow: '0 0 22px rgba(37, 99, 235, 0.65)' } as any,
      default: {
        elevation: 8,
        shadowColor: '#2563EB',
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.6,
        shadowRadius: 12,
      },
    }),
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  text: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
    ...(Platform.OS === 'web' ? ({ textShadow: '0 2px 8px rgba(0, 0, 0, 0.45)' } as any) : {}),
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#93C5FD',
  },
});
