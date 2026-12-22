import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  RefreshControl,
  TextInput,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
  Keyboard,
  Modal,
  useWindowDimensions,
} from 'react-native';
import { Colors } from '../../theme/colors';
import { AppIcon } from '../../components/icons/AppIcon';
import { Card } from '../../components/common/Card';
import { TopNavBar } from '../../components/common/TopNavBar';
import { CalendarPickerModal } from '../../components/common/CalendarPickerModal';
import { DropdownSearchInput } from '../../components/common/DropdownSearchInput';
import { Snapshot } from '../../types';
import {
  money,
  workerSummary,
  sanitizeAmountInput,
  sortEntriesNewestFirst,
  extractPaymentNarration,
  getPaymentModeVisual,
  sortByName,
} from '../../finance';
import { today } from '../../forms';
import { showToast } from '../../context/ToastContext';

export interface WagePaymentPageProps {
  data: Snapshot;
  busy: boolean;
  error?: string;
  onBack: () => void;
  onSave: (values: Record<string, string>) => Promise<boolean> | void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onOpenProfile?: () => void;
  siteId?: string;
  workerId?: string;
}

type DropdownKind = 'SITE' | 'WORKER' | 'MODE' | 'TYPE';
type EntryKindOption = 'WAGE_PAYMENT' | 'EXPENSE';

interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const PAYMENT_MODES = [
  { key: 'CASH', label: 'Cash', icon: 'cash-outline' },
  { key: 'UPI', label: 'UPI', icon: 'qr-code-outline' },
  { key: 'BANK', label: 'Bank', icon: 'business-outline' },
  { key: 'CHEQUE', label: 'Cheque', icon: 'receipt-outline' },
];

const ENTRY_TYPES: Array<{
  key: EntryKindOption;
  label: string;
  shortLabel: string;
  subtitle: string;
  icon: string;
  color: string;
}> = [
  {
    key: 'WAGE_PAYMENT',
    label: 'Wage Paid (-)',
    shortLabel: 'Wage Paid (-)',
    subtitle: 'Paid to worker (reduces due)',
    icon: 'cash-outline',
    color: '#16A34A',
  },
  {
    key: 'EXPENSE',
    label: 'Worker Expense (+)',
    shortLabel: 'Expense (+)',
    subtitle: 'Worker spent on site (adds to due)',
    icon: 'receipt-outline',
    color: '#D97706',
  },
];

export function WagePaymentPage({
  data,
  busy,
  onBack,
  onSave,
  onRefresh,
  refreshing = false,
  onOpenProfile,
  siteId: initialSiteId,
  workerId: initialWorkerId,
}: WagePaymentPageProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isWide = windowWidth >= 640;

  const sortedWorkers = useMemo(() => {
    return [...(data.workers || [])].sort((a, b) => {
      const aActive = a.active !== false ? 0 : 1;
      const bActive = b.active !== false ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
  }, [data.workers]);

  // Form State
  const [formSiteId, setFormSiteId] = useState<string>(
    initialSiteId || (data.sites[0]?.id ? String(data.sites[0].id) : '')
  );
  const [formWorkerId, setFormWorkerId] = useState<string>(() => {
    if (initialWorkerId) return initialWorkerId;
    const firstActive = data.workers?.find((w) => w.active !== false) || data.workers?.[0];
    return firstActive?.id ? String(firstActive.id) : '';
  });
  const [formDate, setFormDate] = useState(today());
  const [formAmount, setFormAmount] = useState('');
  const [formMode, setFormMode] = useState('CASH');
  const [formEntryType, setFormEntryType] = useState<EntryKindOption>('WAGE_PAYMENT');
  const [formNotes, setFormNotes] = useState('');

  // Floating Dropdown & Calendar State
  const [openDropdown, setOpenDropdown] = useState<DropdownKind | null>(null);
  const [workerSearch, setWorkerSearch] = useState('');
  const [dropdownAnchor, setDropdownAnchor] = useState<AnchorRect | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  useEffect(() => {
    if (openDropdown !== 'WORKER') {
      setWorkerSearch('');
    }
  }, [openDropdown]);

  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    if (!q) return sortedWorkers;
    return sortedWorkers.filter(
      (w) =>
        (w.name || '').toLowerCase().includes(q) ||
        (w.skill || '').toLowerCase().includes(q)
    );
  }, [sortedWorkers, workerSearch]);

  const siteTriggerRef = useRef<View>(null);
  const workerTriggerRef = useRef<View>(null);
  const modeTriggerRef = useRef<View>(null);
  const typeTriggerRef = useRef<View>(null);

  // Keyboard awareness for Native & Mobile Web
  const scrollRef = useRef<ScrollView>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        const h = e.endCoordinates?.height;
        setKeyboardHeight(h && h > 0 ? h : 280);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardHeight(0)
    );

    let removeVpListener: (() => void) | undefined;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.visualViewport) {
      const onResize = () => {
        const winH = window.innerHeight;
        const vpH = window.visualViewport?.height || winH;
        const diff = winH - vpH;
        setKeyboardHeight(diff > 120 ? diff : 0);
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

  const scrollInputIntoView = (yOffset: number) => {
    setTimeout(() => scrollRef.current?.scrollTo({ y: yOffset, animated: true }), 90);
    setTimeout(() => scrollRef.current?.scrollTo({ y: yOffset, animated: true }), 260);
  };

  const openMenu = (kind: DropdownKind, ref: React.RefObject<View | null>) => {
    Keyboard.dismiss();
    if (openDropdown === kind) {
      setOpenDropdown(null);
      return;
    }
    const node = ref.current;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0) {
          setDropdownAnchor({ x, y, width, height });
        } else {
          setDropdownAnchor({
            x: 16,
            y: Math.round(windowHeight * 0.28),
            width: Math.min(windowWidth - 32, 600),
            height: 44,
          });
        }
        setOpenDropdown(kind);
      });
    } else {
      setDropdownAnchor({
        x: 16,
        y: Math.round(windowHeight * 0.28),
        width: Math.min(windowWidth - 32, 600),
        height: 44,
      });
      setOpenDropdown(kind);
    }
  };

  const selectedSite = useMemo(
    () => data.sites.find((s) => s.id === formSiteId),
    [data.sites, formSiteId]
  );

  const selectedWorker = useMemo(
    () => data.workers.find((w) => w.id === formWorkerId),
    [data.workers, formWorkerId]
  );

  const selectedModeObj = useMemo(
    () => PAYMENT_MODES.find((m) => m.key === formMode) || PAYMENT_MODES[0],
    [formMode]
  );

  const selectedTypeObj = useMemo(
    () => ENTRY_TYPES.find((t) => t.key === formEntryType) || ENTRY_TYPES[0],
    [formEntryType]
  );

  const recentWagePayments = useMemo(() => {
    const valid = (data.entries || []).filter((e) => {
      if (e.voided_at || e.voidedAt) return false;
      if (e.kind === 'WAGE_PAYMENT') return true;
      return e.kind === 'EXPENSE' && Boolean(e.worker_id || e.workerId);
    });
    return sortEntriesNewestFirst(valid).slice(0, 5);
  }, [data.entries]);

  const handleSavePayment = async () => {
    if (busy) return;
    if (!formSiteId) {
      showToast('Please select a work site', 'e');
      return;
    }
    if (!formWorkerId) {
      showToast('Please select a worker', 'e');
      return;
    }
    const cleanAmount = formAmount.trim();
    if (!cleanAmount || Number(cleanAmount) <= 0) {
      showToast('Please enter a valid amount', 'e');
      return;
    }

    Keyboard.dismiss();
    const isExp = formEntryType === 'EXPENSE';
    const cleanDescription =
      formNotes.trim() || (isExp ? 'Worker Expense' : 'Labour Wage Payment');

    const ok = await onSave({
      entry_kind: formEntryType,
      site_id: formSiteId,
      worker_id: formWorkerId,
      date: formDate,
      party: selectedWorker?.name || (isExp ? 'Worker Expense' : 'Worker Wage'),
      amount: cleanAmount,
      mode: formMode,
      reference: '',
      description: cleanDescription,
    });

    if (ok !== false) {
      setFormAmount('');
      setFormNotes('');
    }
  };

  const menuPositionStyle = useMemo(() => {
    if (!dropdownAnchor) return {};
    const maxMenuH = openDropdown === 'WORKER' ? 280 : 220;
    const menuWidth = Math.min(windowWidth - 16, Math.max(dropdownAnchor.width, 235));
    const spaceBelow = windowHeight - (dropdownAnchor.y + dropdownAnchor.height);
    const openUpward = spaceBelow < maxMenuH + 16 && dropdownAnchor.y > spaceBelow;
    const preferredLeft =
      dropdownAnchor.x + menuWidth <= windowWidth - 8
        ? dropdownAnchor.x
        : dropdownAnchor.x + dropdownAnchor.width - menuWidth;
    const left = Math.max(8, Math.min(preferredLeft, windowWidth - menuWidth - 8));
    if (openUpward) {
      return {
        position: 'absolute' as const,
        bottom: Math.max(12, windowHeight - dropdownAnchor.y + 4),
        left,
        width: menuWidth,
        maxHeight: Math.min(maxMenuH, Math.max(120, dropdownAnchor.y - 16)),
      };
    }
    return {
      position: 'absolute' as const,
      top: dropdownAnchor.y + dropdownAnchor.height + 4,
      left,
      width: menuWidth,
      maxHeight: Math.min(maxMenuH, Math.max(120, spaceBelow - 16)),
    };
  }, [dropdownAnchor, openDropdown, windowHeight, windowWidth]);

  return (
    <KeyboardAvoidingView
      style={styles.pageWrapper}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TopNavBar
        title="Labour Wage Payment"
        icon="cash"
        userInitials={data.user?.name}
        organizationName={data.organization?.name}
        onOpenProfile={onOpenProfile}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onBack={onBack}
      />

      <ScrollView
        ref={scrollRef}
        style={styles.root}
        contentContainerStyle={[
          styles.scroll,
          keyboardHeight > 0 && { paddingBottom: keyboardHeight + 90 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={Colors.primary}
            />
          ) : undefined
        }
      >
        <View style={styles.container}>
          <Card style={styles.inlineFormCard}>
            <View style={styles.formCardHeader}>
              <View style={styles.formHeaderLeft}>
                <View style={styles.formHeaderIcon}>
                  <AppIcon name="cash" size={20} color="#16A34A" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formTitle}>Record Wage Payment</Text>
                  <Text style={styles.formSubtitle}>
                    Pay daily wages or advance to a worker
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.formBody}>
              {/* Work Site Dropdown */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Work Site <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                <View ref={siteTriggerRef} collapsable={false}>
                  <Pressable
                    onPress={() => openMenu('SITE', siteTriggerRef)}
                    style={[
                      styles.dropdownTrigger,
                      openDropdown === 'SITE' && styles.dropdownTriggerActive,
                    ]}
                  >
                    <View style={styles.dropdownLeft}>
                      <AppIcon name="business-outline" size={17} color="#0284C7" />
                      <Text
                        style={[
                          styles.dropdownText,
                          !selectedSite && styles.dropdownPlaceholder,
                        ]}
                        numberOfLines={1}
                      >
                        {selectedSite ? selectedSite.name : 'Select work site'}
                      </Text>
                    </View>
                    <AppIcon
                      name={openDropdown === 'SITE' ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color="#64748B"
                    />
                  </Pressable>
                </View>
              </View>

              {/* Worker Dropdown */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Worker / Labour <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                <View ref={workerTriggerRef} collapsable={false}>
                  <Pressable
                    onPress={() => openMenu('WORKER', workerTriggerRef)}
                    style={[
                      styles.dropdownTrigger,
                      openDropdown === 'WORKER' && styles.dropdownTriggerActive,
                    ]}
                  >
                    <View style={styles.dropdownLeft}>
                      <AppIcon name="person-outline" size={17} color="#16A34A" />
                      <Text
                        style={[
                          styles.dropdownText,
                          !selectedWorker && styles.dropdownPlaceholder,
                        ]}
                        numberOfLines={1}
                      >
                        {selectedWorker
                          ? `${selectedWorker.name} (${selectedWorker.skill || 'Labour'})`
                          : 'Select worker'}
                      </Text>
                    </View>
                    <AppIcon
                      name={openDropdown === 'WORKER' ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color="#64748B"
                    />
                  </Pressable>
                </View>
              </View>

              {/* Paid Amount & Payment Date Row */}
              <View style={[styles.responsiveRow, isWide && styles.twoColRow]}>
                <View style={[styles.inputGroup, isWide && styles.halfCol]}>
                  <Text style={styles.inputLabel}>Payment Date <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <Pressable
                    onPress={() => setIsCalendarOpen(true)}
                    style={styles.datePickerBtn}
                  >
                    <Text style={styles.datePickerBtnText}>{formDate}</Text>
                    <AppIcon name="calendar-outline" size={17} color="#2563EB" />
                  </Pressable>
                </View>
                <View style={[styles.inputGroup, isWide && styles.halfCol]}>
                  <Text style={styles.inputLabel}>Paid Amount (₹) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <View style={styles.amountBoxContainer}>
                    <Text style={styles.amountCurrencyPrefix}>₹</Text>
                    <TextInput
                      value={formAmount}
                      onChangeText={(val) => setFormAmount(sanitizeAmountInput(val))}
                      onFocus={() => scrollInputIntoView(160)}
                      placeholder="0"
                      keyboardType="decimal-pad"
                      placeholderTextColor="#94A3B8"
                      style={styles.amountInput}
                    />
                  </View>
                </View>
              </View>

              {/* Payment Mode (1st) & Entry Type (2nd) Side by Side */}
              <View style={styles.twoColRow}>
                <View style={[styles.inputGroup, styles.halfCol]}>
                  <Text style={styles.inputLabel}>Payment Mode <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <View ref={modeTriggerRef} collapsable={false}>
                    <Pressable
                      onPress={() => openMenu('MODE', modeTriggerRef)}
                      style={[
                        styles.dropdownTrigger,
                        openDropdown === 'MODE' && styles.dropdownTriggerActive,
                      ]}
                    >
                      <View style={styles.dropdownLeft}>
                        <AppIcon name={selectedModeObj.icon} size={16} color="#16A34A" />
                        <Text style={styles.dropdownText} numberOfLines={1}>
                          {selectedModeObj.label}
                        </Text>
                      </View>
                      <AppIcon
                        name={openDropdown === 'MODE' ? 'chevron-up' : 'chevron-down'}
                        size={15}
                        color="#64748B"
                      />
                    </Pressable>
                  </View>
                </View>

                <View style={[styles.inputGroup, styles.halfCol]}>
                  <Text style={styles.inputLabel}>Entry Type <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <View ref={typeTriggerRef} collapsable={false}>
                    <Pressable
                      onPress={() => openMenu('TYPE', typeTriggerRef)}
                      style={[
                        styles.dropdownTrigger,
                        openDropdown === 'TYPE' && styles.dropdownTriggerActive,
                      ]}
                    >
                      <View style={styles.dropdownLeft}>
                        <AppIcon
                          name={selectedTypeObj.icon}
                          size={16}
                          color={selectedTypeObj.color}
                        />
                        <Text style={styles.dropdownText} numberOfLines={1}>
                          {selectedTypeObj.shortLabel}
                        </Text>
                      </View>
                      <AppIcon
                        name={openDropdown === 'TYPE' ? 'chevron-up' : 'chevron-down'}
                        size={15}
                        color="#64748B"
                      />
                    </Pressable>
                  </View>
                </View>
              </View>

              {/* Notes / Remarks */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Notes / Remarks</Text>
                <View style={styles.textInputBox}>
                  <TextInput
                    value={formNotes}
                    onChangeText={setFormNotes}
                    onFocus={() => scrollInputIntoView(300)}
                    placeholder={
                      formEntryType === 'EXPENSE'
                        ? 'e.g. Auto fare, tea, hardware'
                        : 'e.g. Weekly settlement or advance'
                    }
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>

              {/* Action Buttons */}
              <View style={styles.formActionRow}>
                <Pressable
                  onPress={() => {
                    setFormAmount('');
                    setFormNotes('');
                  }}
                  disabled={busy}
                  style={styles.formCancelBtn}
                >
                  <Text style={styles.formCancelBtnText}>Clear</Text>
                </Pressable>

                <Pressable
                  onPress={handleSavePayment}
                  disabled={busy}
                  style={[styles.formSaveBtn, busy && { opacity: 0.6 }]}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <AppIcon name="checkmark" size={17} color="#FFFFFF" />
                      <Text style={styles.formSaveBtnText}>
                        {formEntryType === 'EXPENSE' ? 'Save Expense' : 'Save Payment'}
                      </Text>
                    </>
                  )}
                </Pressable>
              </View>
            </View>
          </Card>

          {/* Recent Wage Payments (Top 10) */}
          <Card style={styles.recentCard}>
            <View style={styles.recentHeaderRow}>
              <View style={styles.recentHeaderLeft}>
                <View style={styles.recentHeaderIcon}>
                  <AppIcon name="time-outline" size={17} color="#16A34A" />
                </View>
                <View>
                  <Text style={styles.recentTitle}>Recent Wage Payments</Text>
                  <Text style={styles.recentSubtitle}>Latest 5 wage entries</Text>
                </View>
              </View>
            </View>

            {recentWagePayments.length === 0 ? (
              <View style={styles.emptyStateBox}>
                <AppIcon name="cash-outline" size={26} color="#94A3B8" />
                <Text style={styles.emptyStateTitle}>No wage payments yet</Text>
                <Text style={styles.emptyStateSubtitle}>
                  Your latest wage payments will appear here
                </Text>
              </View>
            ) : (
              <View style={styles.recentList}>
                {recentWagePayments.map((entry) => {
                  const isExp = entry.kind === 'EXPENSE';
                  const wId = entry.worker_id || entry.workerId;
                  const sId = entry.site_id || entry.siteId;
                  const wName =
                    data.workers.find((w) => w.id === wId)?.name ||
                    entry.party ||
                    'Worker';
                  const sName =
                    data.sites.find((s) => s.id === sId)?.name || 'Site';
                  const narration = extractPaymentNarration(
                    entry.description,
                    isExp ? 'Worker Expense' : 'Labour Wage Payment'
                  );
                  const modeVisual = getPaymentModeVisual(entry.mode);
                  const rawDate = String(entry.date || '').slice(0, 10);
                  const [y, m, d] = rawDate.split('-');
                  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                  const dateLabel = y && m && d ? `${d} ${months[Number(m) - 1] || m} ${y}` : rawDate;

                  return (
                    <View key={entry.id} style={styles.recentItemCard}>
                      <View style={styles.recentTopRow}>
                        <View style={styles.recentTopLeft}>
                          <View style={styles.recentDatePill}>
                            <Text style={styles.recentItemDate}>{dateLabel}</Text>
                          </View>
                          <Text style={styles.recentItemName} numberOfLines={1}>
                            {wName}
                            <Text style={styles.recentItemSite}> · {sName}</Text>
                          </Text>
                        </View>

                        <View style={styles.recentItemRight}>
                          <Text
                            style={[
                              styles.recentItemAmount,
                              isExp && { color: '#B45309' },
                            ]}
                          >
                            {isExp ? `+${money(entry.amount)}` : money(entry.amount)}
                          </Text>
                          <View
                            style={[
                              styles.modeBadge,
                              isExp
                                ? { backgroundColor: '#FEF3C7', borderColor: '#FDE68A' }
                                : { backgroundColor: modeVisual.bg, borderColor: modeVisual.border },
                            ]}
                          >
                            <Text
                              style={[
                                styles.modeBadgeText,
                                { color: isExp ? '#B45309' : modeVisual.color },
                              ]}
                            >
                              {isExp ? 'Expense' : modeVisual.label}
                            </Text>
                          </View>
                        </View>
                      </View>

                      {Boolean(narration) && (
                        <View style={styles.recentNarrationBox}>
                          <Text style={styles.recentNarrationText}>{narration}</Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </Card>
        </View>
      </ScrollView>

      {/* Floating Dropdown Overlay Modal (never pushes UI down) */}
      <Modal
        transparent
        visible={openDropdown !== null}
        animationType="none"
        onRequestClose={() => setOpenDropdown(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpenDropdown(null)}
          />
          <View style={[styles.floatingDropdownCard, menuPositionStyle]}>
            {openDropdown === 'SITE' && (
              data.sites.length === 0 ? (
                <Text style={styles.dropdownEmptyText}>
                  No sites available. Create a site first.
                </Text>
              ) : (
                <ScrollView
                  style={styles.dropdownScroll}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                >
                  {sortByName(data.sites).map((s) => {
                    const selected = s.id === formSiteId;
                    return (
                      <Pressable
                        key={s.id}
                        onPress={() => {
                          setFormSiteId(String(s.id));
                          setOpenDropdown(null);
                        }}
                        style={[
                          styles.dropdownItem,
                          selected && styles.dropdownItemSelected,
                        ]}
                      >
                        <View style={styles.dropdownItemLeft}>
                          <AppIcon
                            name="business-outline"
                            size={15}
                            color={selected ? '#1D4ED8' : '#64748B'}
                          />
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.dropdownItemText,
                                selected && styles.dropdownItemTextSelected,
                              ]}
                              numberOfLines={1}
                            >
                              {s.name}
                            </Text>
                            {s.address ? (
                              <Text style={styles.dropdownItemSub} numberOfLines={1}>
                                {s.address}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                        {selected && <AppIcon name="checkmark" size={16} color="#1D4ED8" />}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )
            )}

            {openDropdown === 'WORKER' && (
              sortedWorkers.length === 0 ? (
                <Text style={styles.dropdownEmptyText}>
                  No workers available. Add a worker first.
                </Text>
              ) : (
                <>
                  <DropdownSearchInput
                    value={workerSearch}
                    onChangeText={setWorkerSearch}
                    placeholder="Search worker..."
                  />
                  {filteredWorkers.length === 0 ? (
                    <Text style={styles.dropdownEmptyText}>No matching worker found.</Text>
                  ) : (
                    <ScrollView
                      style={styles.dropdownScroll}
                      nestedScrollEnabled
                      keyboardShouldPersistTaps="handled"
                    >
                      {filteredWorkers.map((w) => {
                        const selected = w.id === formWorkerId;
                        const wf = workerSummary(w, data.attendance, data.entries);
                        const wBal = Number(wf.balance || 0);
                        return (
                          <Pressable
                            key={w.id}
                            onPress={() => {
                              setFormWorkerId(String(w.id));
                              setOpenDropdown(null);
                            }}
                            style={[
                              styles.dropdownItem,
                              selected && styles.dropdownItemSelected,
                            ]}
                          >
                            <View style={styles.dropdownItemLeft}>
                              <AppIcon
                                name="person-outline"
                                size={15}
                                color={selected ? '#15803D' : '#64748B'}
                              />
                              <View style={{ flex: 1 }}>
                                <Text
                                  style={[
                                    styles.dropdownItemText,
                                    selected && styles.dropdownItemTextSelected,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {w.name}
                                </Text>
                                <Text style={styles.dropdownItemSub} numberOfLines={1}>
                                  {w.skill || 'Labour'}
                                  {w.active === false ? ' · Inactive' : ''}
                                </Text>
                              </View>
                            </View>
                            <View style={styles.dropdownItemRight}>
                              <Text
                                style={[
                                  styles.workerBalanceMini,
                                  wBal > 0
                                    ? styles.balanceDue
                                    : wBal < 0
                                      ? styles.balanceAdv
                                      : styles.balanceSettled,
                                ]}
                              >
                                {wBal > 0
                                  ? `Due ${money(wBal)}`
                                  : wBal < 0
                                    ? `Adv ${money(Math.abs(wBal))}`
                                    : 'Settled'}
                              </Text>
                              {selected && <AppIcon name="checkmark" size={16} color="#15803D" />}
                            </View>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  )}
                </>
              )
            )}

            {openDropdown === 'MODE' && (
              <ScrollView
                style={styles.dropdownScroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {PAYMENT_MODES.map((m) => {
                  const selected = m.key === formMode;
                  return (
                    <Pressable
                      key={m.key}
                      onPress={() => {
                        setFormMode(m.key);
                        setOpenDropdown(null);
                      }}
                      style={[
                        styles.dropdownItem,
                        selected && styles.dropdownItemSelected,
                      ]}
                    >
                      <View style={styles.dropdownItemLeft}>
                        <AppIcon
                          name={m.icon}
                          size={16}
                          color={selected ? '#15803D' : '#64748B'}
                        />
                        <Text
                          style={[
                            styles.dropdownItemText,
                            selected && styles.dropdownItemTextSelected,
                          ]}
                        >
                          {m.label}
                        </Text>
                      </View>
                      {selected && <AppIcon name="checkmark" size={16} color="#15803D" />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {openDropdown === 'TYPE' && (
              <ScrollView
                style={styles.dropdownScroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {ENTRY_TYPES.map((t) => {
                  const selected = t.key === formEntryType;
                  return (
                    <Pressable
                      key={t.key}
                      onPress={() => {
                        setFormEntryType(t.key);
                        setOpenDropdown(null);
                      }}
                      style={[
                        styles.dropdownItem,
                        selected && styles.dropdownItemSelected,
                      ]}
                    >
                      <View style={styles.dropdownItemLeft}>
                        <AppIcon
                          name={t.icon}
                          size={16}
                          color={selected ? t.color : '#64748B'}
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.dropdownItemText,
                              selected && styles.dropdownItemTextSelected,
                            ]}
                          >
                            {t.label}
                          </Text>
                          <Text style={styles.dropdownItemSub} numberOfLines={1}>
                            {t.subtitle}
                          </Text>
                        </View>
                      </View>
                      {selected && <AppIcon name="checkmark" size={16} color="#1D4ED8" />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {isCalendarOpen && (
        <CalendarPickerModal
          visible={isCalendarOpen}
          title="Select Payment Date"
          selectedDate={formDate}
          onSelect={(d) => {
            if (d) setFormDate(d);
            setIsCalendarOpen(false);
          }}
          onClose={() => setIsCalendarOpen(false)}
        />
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  pageWrapper: { flex: 1, backgroundColor: '#F8FAFC' },
  root: { flex: 1 },
  scroll: { paddingBottom: 40 },
  container: { padding: 14, gap: 14, maxWidth: 820, width: '100%', alignSelf: 'center' },

  inlineFormCard: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 14,
  },
  formCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  formHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  formHeaderIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  formSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  formBody: {
    gap: 12,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },

  // Select Trigger & Floating Dropdown Modal
  dropdownTrigger: {
    height: 44,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    gap: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  dropdownTriggerActive: {
    borderColor: '#2563EB',
    backgroundColor: '#FFFFFF',
  },
  dropdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  dropdownText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  dropdownPlaceholder: {
    color: '#94A3B8',
    fontWeight: '500',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.14)',
  },
  floatingDropdownCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
    elevation: 10,
  },
  dropdownScroll: {
    maxHeight: 216,
  },
  dropdownEmptyText: {
    padding: 14,
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  dropdownItemSelected: {
    backgroundColor: '#EFF6FF',
  },
  dropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  dropdownItemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dropdownItemText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  dropdownItemTextSelected: {
    color: '#1D4ED8',
  },
  dropdownItemSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },

  workerBalanceMini: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  balanceDue: {
    color: '#DC2626',
    backgroundColor: '#FEE2E2',
  },
  balanceAdv: {
    color: '#15803D',
    backgroundColor: '#DCFCE7',
  },
  balanceSettled: {
    color: '#475569',
    backgroundColor: '#F1F5F9',
  },

  responsiveRow: {
    gap: 12,
    width: '100%',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  halfCol: {
    flex: 1,
    minWidth: 0,
  },

  textInputBox: {
    height: 44,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    width: '100%',
  },
  textInput: {
    flex: 1,
    height: 40,
    fontSize: 14,
    color: '#0F172A',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  datePickerBtn: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    width: '100%',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  datePickerBtnText: {
    fontSize: 14,
    color: '#0F172A',
    fontWeight: '600',
  },
  amountBoxContainer: {
    height: 44,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 6,
    width: '100%',
  },
  amountCurrencyPrefix: {
    fontSize: 18,
    fontWeight: '800',
    color: '#16A34A',
  },
  amountInput: {
    flex: 1,
    height: 42,
    fontSize: 18,
    fontWeight: '800',
    color: '#16A34A',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },

  formActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    width: '100%',
  },
  formCancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  formCancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  formSaveBtn: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    gap: 6,
    borderRadius: 12,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 3,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  formSaveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  // Recent Wage Payments (Top 10)
  recentCard: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  recentHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
  },
  recentHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  recentHeaderIcon: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  recentSubtitle: {
    fontSize: 11,
    color: '#64748B',
  },
  recentCountBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  recentCountText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  emptyStateBox: {
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  emptyStateTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  emptyStateSubtitle: {
    fontSize: 11,
    color: '#94A3B8',
  },
  recentList: {
    gap: 5,
  },
  recentItemCard: {
    paddingVertical: 6,
    paddingHorizontal: 9,
    backgroundColor: '#FFFFFF',
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 4,
  },
  recentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  recentTopLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  recentItemName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  recentItemSite: {
    fontSize: 11,
    fontWeight: '500',
    color: '#64748B',
  },
  recentDatePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  recentItemDate: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#475569',
  },
  recentNarrationBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  recentNarrationText: {
    fontSize: 10.5,
    color: '#334155',
    lineHeight: 14,
  },
  recentItemRight: {
    alignItems: 'flex-end',
    gap: 2,
    flexShrink: 0,
  },
  recentItemAmount: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  modeBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
  },
  modeBadgeText: {
    fontSize: 9,
    fontWeight: '700',
  },
});
