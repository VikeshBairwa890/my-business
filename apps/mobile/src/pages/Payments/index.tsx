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
import { Snapshot, Row } from '../../types';
import { EditEntryValues } from '../../components/common/EditEntryModal';
import { ReceivePaymentPage } from '../Entries/ReceivePaymentPage';
import { WagePaymentPage } from '../Entries/WagePaymentPage';
import { MaterialBillPage } from '../Entries/MaterialBillPage';
import { ExpenseBillPage } from '../Entries/ExpenseBillPage';
import { CommissionPage } from '../Entries/CommissionPage';
import { SupplierPaymentPage } from '../Entries/SupplierPaymentPage';

export type PaymentSubpage = 'MENU' | 'RECEIVED' | 'WAGE' | 'MATERIAL' | 'EXPENSE' | 'COMMISSION' | 'SUPPLIER';

export interface PaymentsPageProps {
  data: Snapshot;
  onOpenEntry?: (kind: string, siteId?: string, workerId?: string) => void;
  onSaveEntry: (
    kind: string,
    values: Record<string, string>,
    siteId?: string,
    workerId?: string
  ) => Promise<boolean> | void;
  onUpdateEntry?: (entry: Row, values: EditEntryValues) => Promise<void>;
  onOpenProfile?: () => void;
  onAddSupplier?: () => void;
  onBack?: () => void;
  defaultView?: PaymentSubpage;
  onViewChange?: (view: PaymentSubpage) => void;
  refreshing: boolean;
  onRefresh: () => void;
  busy: boolean;
  error: string;
  initialSiteId?: string;
}

export function PaymentsPage({
  data,
  onSaveEntry,
  onUpdateEntry,
  onOpenProfile,
  onAddSupplier,
  onBack,
  defaultView = 'MENU',
  onViewChange,
  refreshing,
  onRefresh,
  busy,
  error,
  initialSiteId,
}: PaymentsPageProps) {
  const [subpage, setSubpage] = useState<PaymentSubpage>(defaultView);

  useEffect(() => {
    setSubpage(defaultView);
  }, [defaultView]);

  const navigateSubpage = (target: PaymentSubpage, urlPath: string) => {
    setSubpage(target);
    onViewChange?.(target);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.pushState({ paymentsSubpage: target }, '', urlPath);
    }
  };

  const handleBackToMenu = () => {
    navigateSubpage('MENU', '/payments');
  };

  // Intercept hardware / mobile back press so user returns to Payments Menu instead of Home
  useEffect(() => {
    if (subpage === 'MENU') return;

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') {
        const onPopState = () => {
          setSubpage('MENU');
          onViewChange?.('MENU');
        };
        window.addEventListener('popstate', onPopState);
        return () => window.removeEventListener('popstate', onPopState);
      }
      return;
    }

    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSubpage('MENU');
      onViewChange?.('MENU');
      return true;
    });
    return () => backSub.remove();
  }, [subpage, onViewChange]);

  // 1. Received Payment Page (/payments/receive)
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

  // 2. Labour Wage Page (/payments/wage)
  if (subpage === 'WAGE') {
    return (
      <WagePaymentPage
        data={data}
        busy={busy}
        error={error}
        onBack={handleBackToMenu}
        onSave={(vals) =>
          onSaveEntry(
            vals.entry_kind || 'WAGE_PAYMENT',
            vals,
            vals.site_id,
            vals.worker_id
          )
        }
        onRefresh={onRefresh}
        refreshing={refreshing}
        onOpenProfile={onOpenProfile}
        siteId={initialSiteId}
      />
    );
  }

  // 3. Material Bill Page (/payments/material)
  if (subpage === 'MATERIAL') {
    return (
      <MaterialBillPage
        data={data}
        busy={busy}
        error={error}
        onBack={handleBackToMenu}
        onSave={(vals) => onSaveEntry('MATERIAL', vals, vals.site_id)}
        onUpdateEntry={onUpdateEntry}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onOpenProfile={onOpenProfile}
        onAddSupplier={onAddSupplier}
        siteId={initialSiteId}
      />
    );
  }

  // 4. Site Expense Page (/payments/expense)
  if (subpage === 'EXPENSE') {
    return (
      <ExpenseBillPage
        data={data}
        busy={busy}
        error={error}
        onBack={handleBackToMenu}
        onSave={(vals) => onSaveEntry('EXPENSE', vals, vals.site_id)}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onOpenProfile={onOpenProfile}
        siteId={initialSiteId}
      />
    );
  }

  if (subpage === 'COMMISSION') {
    return (
      <CommissionPage
        data={data}
        busy={busy}
        error={error}
        onBack={handleBackToMenu}
        onSave={(vals) => onSaveEntry('COMMISSION', vals, vals.site_id)}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onOpenProfile={onOpenProfile}
        siteId={initialSiteId}
      />
    );
  }

  if (subpage === 'SUPPLIER') {
    return (
      <SupplierPaymentPage
        data={data}
        busy={busy}
        error={error}
        onBack={handleBackToMenu}
        onSave={(vals) => onSaveEntry('SUPPLIER_PAYMENT', vals, vals.site_id)}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onOpenProfile={onOpenProfile}
        siteId={initialSiteId}
      />
    );
  }

  const menuOptions = [
    {
      id: 'commission',
      title: 'Commission',
      subtitle: 'Record supplier or partner commission',
      icon: 'pricetag-outline',
      iconColor: '#1D4ED8',
      iconBg: '#DBEAFE',
      onPress: () => navigateSubpage('COMMISSION', '/payments/commission'),
    },
    {
      id: 'wage',
      title: 'Labour Wage',
      subtitle: 'Pay worker wages or expenses',
      icon: 'cash-outline',
      iconColor: '#047857',
      iconBg: '#D1FAE5',
      onPress: () => navigateSubpage('WAGE', '/payments/wage'),
    },
    {
      id: 'received',
      title: 'Received Payment',
      subtitle: 'Money received from client / site owner',
      icon: 'arrow-down-circle',
      iconColor: '#16A34A',
      iconBg: '#DCFCE7',
      onPress: () => navigateSubpage('RECEIVED', '/payments/receive'),
    },
    {
      id: 'supplier',
      title: 'Supplier Payment',
      subtitle: 'Pay material supplier bill or advance',
      icon: 'storefront-outline',
      iconColor: '#B45309',
      iconBg: '#FEF3C7',
      onPress: () => navigateSubpage('SUPPLIER', '/payments/supplier'),
    },
    {
      id: 'expense',
      title: 'Site Expense',
      subtitle: 'Record fuel, tea, rent & site expenses',
      icon: 'receipt-outline',
      iconColor: '#BE123C',
      iconBg: '#FFE4E6',
      onPress: () => navigateSubpage('EXPENSE', '/payments/expense'),
    },
  ];

  return (
    <View style={styles.pageWrapper}>
      <TopNavBar
        title="Payment"
        subtitle="Receipts, wages & site expenses"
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
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 54,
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
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleText: {
    fontSize: 14.5,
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
