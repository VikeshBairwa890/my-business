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
import { DailyHaziriPage, DailyHaziriPageProps } from './DailyHaziriPage';
import { MonthlyAttendancePage, MonthlyAttendancePageProps } from './MonthlyAttendancePage';
import { BulkAttendancePage, BulkAttendancePageProps } from './BulkAttendancePage';

export { DailyHaziriPage } from './DailyHaziriPage';
export type { DailyHaziriPageProps } from './DailyHaziriPage';
export { DailyHaziriPage as DailyAttendancePage } from './DailyHaziriPage';

export { MonthlyAttendancePage } from './MonthlyAttendancePage';
export type { MonthlyAttendancePageProps } from './MonthlyAttendancePage';
export { MonthlyAttendancePage as MonthlyRegisterPage } from './MonthlyAttendancePage';

export { BulkAttendancePage } from './BulkAttendancePage';
export type { BulkAttendancePageProps } from './BulkAttendancePage';
export { MarkAttendancePage } from './MarkAttendancePage';
export type { MarkAttendancePageProps } from './MarkAttendancePage';

export interface AttendancePageProps {
  data: Snapshot;
  onOpenAttendanceModal: (siteId?: string, workerId?: string, existing?: Row) => void;
  onOpenProfile?: () => void;
  onBack?: () => void;
  defaultView?: 'MENU' | 'DAILY' | 'MONTHLY' | 'BULK';
  onViewChange?: (view: 'MENU' | 'DAILY' | 'MONTHLY' | 'BULK') => void;
  monthlyWorkerId?: string;
  onMonthlyWorkerChange?: (id: string) => void;
  monthlyMonthYear?: { year: number; month: number };
  onMonthlyMonthYearChange?: (val: { year: number; month: number }) => void;
  refreshing: boolean;
  onRefresh: () => void;
  onBulkAttendanceSaved?: (records: Row[]) => void;
}

export function AttendancePage({
  data,
  onOpenAttendanceModal,
  onOpenProfile,
  onBack,
  defaultView = 'MENU',
  onViewChange,
  monthlyWorkerId,
  onMonthlyWorkerChange,
  monthlyMonthYear,
  onMonthlyMonthYearChange,
  refreshing,
  onRefresh,
  onBulkAttendanceSaved,
}: AttendancePageProps) {
  const [subpage, setSubpage] = useState<'MENU' | 'DAILY' | 'MONTHLY' | 'BULK'>(defaultView);

  const handleBackToMenu = () => {
    setSubpage('MENU');
    onViewChange?.('MENU');
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.location.pathname.startsWith('/attendance/')) {
        window.history.pushState(null, '', '/attendance');
      }
    }
  };

  const handleSelectSubpage = (target: 'DAILY' | 'MONTHLY' | 'BULK') => {
    setSubpage(target);
    onViewChange?.(target);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.pushState({ attendanceSubpage: target }, '', `/attendance/${target.toLowerCase()}`);
    }
  };

  // Mobile Hardware Back Button (Android back button & gesture navigation)
  useEffect(() => {
    if (subpage === 'MENU') return;

    if (Platform.OS === 'web') {
      let popListener: (() => void) | null = null;
      if (typeof window !== 'undefined') {
        popListener = () => {
          setSubpage('MENU');
          onViewChange?.('MENU');
        };
        window.addEventListener('popstate', popListener);
      }
      return () => {
        if (popListener && typeof window !== 'undefined') {
          window.removeEventListener('popstate', popListener);
        }
      };
    }

    const onBackPress = () => {
      handleBackToMenu();
      return true; // Stop event bubbling so App.tsx does not jump straight to home!
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);

    return () => {
      sub.remove();
    };
  }, [subpage]);

  // If user selected Monthly Attendance page
  if (subpage === 'MONTHLY') {
    return (
      <MonthlyAttendancePage
        data={data}
        onOpenAttendanceModal={onOpenAttendanceModal}
        onOpenProfile={onOpenProfile}
        onBack={handleBackToMenu}
        refreshing={refreshing}
        onRefresh={onRefresh}
        selectedWorkerId={monthlyWorkerId}
        onSelectWorkerId={onMonthlyWorkerChange}
        monthYear={monthlyMonthYear}
        onMonthYearChange={onMonthlyMonthYearChange}
      />
    );
  }

  // If user selected Daily Attendance page
  if (subpage === 'DAILY') {
    return (
      <DailyHaziriPage
        data={data}
        onOpenAttendanceModal={onOpenAttendanceModal}
        onOpenProfile={onOpenProfile}
        onBack={handleBackToMenu}
        refreshing={refreshing}
        onRefresh={onRefresh}
      />
    );
  }

  // If user selected Bulk Attendance page
  if (subpage === 'BULK') {
    return (
      <BulkAttendancePage
        data={data}
        onBack={handleBackToMenu}
        refreshing={refreshing}
        onRefresh={onRefresh}
        onBulkAttendanceSaved={onBulkAttendanceSaved}
      />
    );
  }

  // =========================================================================
  // ATTENDANCE SELECTION SCREEN (Exact 3 Cards from Screenshot - Sleek & Compact)
  // =========================================================================
  const menuOptions = [
    {
      id: 'bulk',
      title: 'Bulk Attendance',
      subtitle: '1 Site • Mark multiple workers at once',
      icon: 'people',
      iconColor: '#2563EB',
      iconBg: '#EFF6FF',
      onPress: () => handleSelectSubpage('BULK'),
    },
    {
      id: 'daily',
      title: 'Daily Attendance',
      subtitle: 'All Sites • Day register, OT & Voice Mic',
      icon: 'time',
      iconColor: '#D97706',
      iconBg: '#FEF3C7',
      onPress: () => handleSelectSubpage('DAILY'),
    },
    {
      id: 'monthly',
      title: 'Monthly Attendance',
      subtitle: '1 Worker • Full month sheet & PDF slip',
      icon: 'calendar',
      iconColor: '#C2410C',
      iconBg: '#FFEDD5',
      onPress: () => handleSelectSubpage('MONTHLY'),
    },
  ];

  return (
    <View style={styles.pageWrapper}>
      {/* Top Header */}
      <TopNavBar
        title="Attendance"
        subtitle="Worker attendance & registers"
        userInitials={data.user.name}
        organizationName={data.organization.name}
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
                  <AppIcon
                    name={item.icon as any}
                    size={18}
                    color={item.iconColor}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitleText}>{item.title}</Text>
                  <Text style={styles.cardSubtitleText}>{item.subtitle}</Text>
                </View>
              </View>

              <AppIcon name="chevron-forward" size={16} color="#94A3B8" />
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
    width: 32,
    height: 32,
    borderRadius: 16,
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
