import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  RefreshControl,
  Platform,
  BackHandler,
} from 'react-native';
import { Colors } from '../../theme/colors';
import { AppIcon } from '../../components/icons/AppIcon';
import { TopNavBar } from '../../components/common/TopNavBar';
import { Snapshot } from '../../types';
import { ReceivePaymentPage } from '../Entries/ReceivePaymentPage';
import { PaymentOutPage } from '../Entries/PaymentOutPage';

export interface PaymentsPageProps {
  data: Snapshot;
  onOpenEntry?: (kind: string, siteId?: string, workerId?: string) => void;
  onSaveEntry: (
    kind: string,
    values: Record<string, string>,
    siteId?: string,
    workerId?: string
  ) => Promise<boolean> | void;
  onOpenProfile?: () => void;
  onBack?: () => void;
  defaultView?: 'MENU' | 'RECEIVED' | 'PAYMENT';
  refreshing: boolean;
  onRefresh: () => void;
  busy: boolean;
  error: string;
  initialSiteId?: string;
}

export function PaymentsPage({
  data,
  onSaveEntry,
  onOpenProfile,
  onBack,
  defaultView = 'MENU',
  refreshing,
  onRefresh,
  busy,
  error,
  initialSiteId,
}: PaymentsPageProps) {
  const [subpage, setSubpage] = useState<'MENU' | 'RECEIVED' | 'PAYMENT'>(defaultView);

  const handleBackToMenu = () => {
    setSubpage('MENU');
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.pushState(null, '', '/payments');
    }
  };

  // Intercept hardware / mobile back press so user returns to Payments Menu instead of Home
  useEffect(() => {
    if (subpage === 'MENU') return;

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') {
        const onPopState = () => {
          setSubpage('MENU');
        };
        window.addEventListener('popstate', onPopState);
        return () => window.removeEventListener('popstate', onPopState);
      }
      return;
    }

    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSubpage('MENU');
      return true;
    });
    return () => backSub.remove();
  }, [subpage]);

  // If user selected Received Payment (पैसा आया)
  if (subpage === 'RECEIVED') {
    return (
      <ReceivePaymentPage
        data={data}
        busy={busy}
        error={error}
        onBack={handleBackToMenu}
        onSave={(vals) => onSaveEntry('RECEIPT', vals, vals.site_id)}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onOpenProfile={onOpenProfile}
        siteId={initialSiteId}
      />
    );
  }

  // If user selected Payment Out (पैसा दिया)
  if (subpage === 'PAYMENT') {
    return (
      <PaymentOutPage
        data={data}
        busy={busy}
        error={error}
        onBack={handleBackToMenu}
        onSave={(kind, vals, wId) => onSaveEntry(kind, vals, vals.site_id, wId)}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onOpenProfile={onOpenProfile}
        siteId={initialSiteId}
      />
    );
  }

  // =========================================================================
  // PAYMENTS SELECTION SCREEN (Exact same clean design as Attendance page)
  // =========================================================================
  const menuOptions = [
    {
      id: 'received',
      title: 'Received Payment',
      subtitle: 'Money received from client / site owner',
      icon: 'arrow-down-circle',
      iconColor: '#16A34A',
      iconBg: '#DCFCE7',
      onPress: () => {
        setSubpage('RECEIVED');
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          window.history.pushState({ subpage: 'RECEIVED' }, '', '/payments/receive');
        }
      },
    },
    {
      id: 'payment',
      title: 'Payment Out',
      subtitle: 'Pay supplier bills or worker wages',
      icon: 'arrow-up-circle',
      iconColor: '#2563EB',
      iconBg: '#EFF6FF',
      onPress: () => {
        setSubpage('PAYMENT');
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          window.history.pushState({ subpage: 'PAYMENT' }, '', '/payments/out');
        }
      },
    },
  ];

  return (
    <View style={styles.pageWrapper}>
      {/* Top Header matching Attendance exactly */}
      <TopNavBar
        title="Payment"
        subtitle="Payment & client receipts"
        userInitials={data.user?.name}
        organizationName={data.organization?.name}
        onOpenProfile={onOpenProfile}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onBack={onBack}
      />

      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
          />
        }
      >
        <View style={styles.container}>
          {menuOptions.map((item) => (
            <Pressable
              key={item.id}
              onPress={item.onPress}
              style={({ pressed }) => [
                styles.menuCard,
                pressed && styles.menuCardPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={item.title}
            >
              <View style={styles.cardLeftContent}>
                <View style={[styles.iconWrap, { backgroundColor: item.iconBg }]}>
                  <AppIcon name={item.icon as any} size={18} color={item.iconColor} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitleText}>{item.title}</Text>
                  <Text style={styles.cardSubtitleText}>{item.subtitle}</Text>
                </View>
              </View>

              <AppIcon name="chevron-forward" size={18} color="#94A3B8" />
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  pageWrapper: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  root: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scroll: {
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  container: {
    maxWidth: 600,
    width: '100%',
    alignSelf: 'center',
    gap: 8,
  },
  menuCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 10,
    paddingHorizontal: 14,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...Platform.select({
      web: {
        cursor: 'pointer',
        boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
      } as any,
      default: {
        elevation: 1,
      },
    }),
  },
  menuCardPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.99 }],
    backgroundColor: '#F8FAFC',
  },
  cardLeftContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  cardSubtitleText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#64748B',
    marginTop: 1,
  },
});
