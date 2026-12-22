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
import { Snapshot } from '../../types';
import {
  money,
  sanitizeAmountInput,
  siteSummary,
  sortEntriesNewestFirst,
  extractPaymentNarration,
  getPaymentModeVisual,
  sortByName,
} from '../../finance';
import { today } from '../../forms';
import { showToast } from '../../context/ToastContext';

export interface ReceivePaymentPageProps {
  data: Snapshot;
  busy: boolean;
  error?: string;
  onBack: () => void;
  onSave: (values: Record<string, string>) => Promise<boolean> | void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onOpenProfile?: () => void;
  siteId?: string;
}

type DropdownKind = 'SITE' | 'MODE';

interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const PAYMENT_OPTIONS = [
  { key: 'UPI', label: 'UPI', icon: 'qr-code-outline' },
  { key: 'BANK', label: 'Bank', icon: 'business-outline' },
  { key: 'CASH', label: 'Cash', icon: 'cash-outline' },
  { key: 'CHEQUE', label: 'Cheque', icon: 'receipt-outline' },
  { key: 'ONLINE', label: 'Online', icon: 'globe-outline' },
];

export function ReceivePaymentPage({
  data,
  busy,
  onBack,
  onSave,
  onRefresh,
  refreshing = false,
  onOpenProfile,
  siteId: initialSiteId,
}: ReceivePaymentPageProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isWide = windowWidth >= 640;

  // Form State
  const [formSiteId, setFormSiteId] = useState<string>(
    initialSiteId || (data.sites[0]?.id ? String(data.sites[0].id) : '')
  );
  const [formDate, setFormDate] = useState(today());
  const [formParty, setFormParty] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formMode, setFormMode] = useState('UPI');
  const [formNotes, setFormNotes] = useState('');

  // Floating Dropdown & Calendar State
  const [openDropdown, setOpenDropdown] = useState<DropdownKind | null>(null);
  const [dropdownAnchor, setDropdownAnchor] = useState<AnchorRect | null>(null);
  const [isFormCalendarOpen, setIsFormCalendarOpen] = useState(false);

  const siteTriggerRef = useRef<View>(null);
  const modeTriggerRef = useRef<View>(null);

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

  const menuPositionStyle = useMemo(() => {
    if (!dropdownAnchor) return {};
    const maxMenuH = 220;
    const menuWidth = Math.min(windowWidth - 16, Math.max(dropdownAnchor.width, 190));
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
  }, [dropdownAnchor, windowHeight, windowWidth]);

  const selectedSite = useMemo(
    () => data.sites.find((s) => s.id === formSiteId),
    [data.sites, formSiteId]
  );

  const selectedModeObj = useMemo(
    () => PAYMENT_OPTIONS.find((m) => m.key === formMode) || PAYMENT_OPTIONS[0],
    [formMode]
  );

  const recentReceipts = useMemo(() => {
    const valid = (data.entries || []).filter(
      (e) => e.kind === 'RECEIPT' && !e.voided_at && !e.voidedAt
    );
    return sortEntriesNewestFirst(valid).slice(0, 5);
  }, [data.entries]);

  const handleSavePayment = async () => {
    if (busy) return;
    if (!formSiteId) {
      showToast('Please select a work site', 'e');
      return;
    }
    const cleanAmount = formAmount.trim();
    if (!cleanAmount || Number(cleanAmount) <= 0) {
      showToast('Please enter a valid received amount', 'e');
      return;
    }

    Keyboard.dismiss();
    const cleanDescription = formNotes.trim() || 'Client Payment Received';
    const defaultParty = selectedSite?.owner_name || selectedSite?.client_name || '';

    const ok = await onSave({
      site_id: formSiteId,
      date: formDate,
      party: formParty.trim() || defaultParty,
      amount: cleanAmount,
      mode: formMode,
      reference: '',
      description: cleanDescription,
    });

    if (ok !== false) {
      setFormParty('');
      setFormAmount('');
      setFormNotes('');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.pageWrapper}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TopNavBar
        title="Received Payment"
        icon="arrow-down-circle"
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
          {/* 1. CLIENT RECEIPT ENTRY CARD */}
          <Card style={styles.inlineFormCard}>
            <View style={styles.formCardHeader}>
              <View style={styles.formHeaderLeft}>
                <View style={styles.formHeaderIcon}>
                  <AppIcon name="arrow-down-circle" size={20} color="#2563EB" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formTitle}>Record Client Payment</Text>
                  <Text style={styles.formSubtitle}>
                    Log money received from client or site owner
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.formBody}>
              {/* Work Site Dropdown (Full Row) */}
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

              {/* Client / Payer Name & Receipt Date */}
              <View style={[styles.responsiveRow, isWide && styles.twoColRow]}>
                <View style={[styles.inputGroup, isWide && styles.halfCol]}>
                  <Text style={styles.inputLabel}>Client / Payer Name</Text>
                  <View style={styles.textInputBox}>
                    <TextInput
                      value={formParty}
                      onChangeText={setFormParty}
                      onFocus={() => scrollInputIntoView(120)}
                      placeholder={
                        selectedSite?.owner_name ||
                        selectedSite?.client_name ||
                        'e.g. Rajesh Sharma'
                      }
                      placeholderTextColor="#94A3B8"
                      style={styles.textInput}
                    />
                  </View>
                </View>

                <View style={[styles.inputGroup, isWide && styles.halfCol]}>
                  <Text style={styles.inputLabel}>Receipt Date <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <Pressable
                    onPress={() => setIsFormCalendarOpen(true)}
                    style={styles.datePickerBtn}
                  >
                    <Text style={styles.datePickerBtnText}>{formDate}</Text>
                    <AppIcon name="calendar-outline" size={17} color="#2563EB" />
                  </Pressable>
                </View>
              </View>

              {/* Received Amount & Payment Mode Row */}
              <View style={styles.twoColRow}>
                <View style={[styles.inputGroup, styles.halfCol]}>
                  <Text style={styles.inputLabel}>Received Amount (₹) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <View style={styles.amountBoxContainer}>
                    <Text style={styles.amountCurrencyPrefix}>₹</Text>
                    <TextInput
                      value={formAmount}
                      onChangeText={(val) => setFormAmount(sanitizeAmountInput(val))}
                      onFocus={() => scrollInputIntoView(210)}
                      placeholder="50000"
                      keyboardType="decimal-pad"
                      placeholderTextColor="#94A3B8"
                      style={styles.amountInput}
                    />
                  </View>
                </View>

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
                        <AppIcon name={selectedModeObj.icon} size={16} color="#2563EB" />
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
              </View>

              {/* Notes / Milestone (Full Width) */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Notes / Milestone</Text>
                <View style={styles.textInputBox}>
                  <TextInput
                    value={formNotes}
                    onChangeText={setFormNotes}
                    onFocus={() => scrollInputIntoView(290)}
                    placeholder="e.g. 2nd Slab Payment or Advance"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>

              {/* Action Buttons (Equal Width) */}
              <View style={styles.formActionRow}>
                <Pressable
                  onPress={() => {
                    setFormParty('');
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
                      <Text style={styles.formSaveBtnText}>Save Payment</Text>
                    </>
                  )}
                </Pressable>
              </View>
            </View>
          </Card>

          {/* 2. RECENT RECEIVED PAYMENTS (TOP 10) */}
          <Card style={styles.recentCard}>
            <View style={styles.recentHeaderRow}>
              <View style={styles.recentHeaderLeft}>
                <View style={styles.recentHeaderIcon}>
                  <AppIcon name="time-outline" size={17} color="#2563EB" />
                </View>
                <View>
                  <Text style={styles.recentTitle}>Recent Received Payments</Text>
                  <Text style={styles.recentSubtitle}>Latest 5 client receipts</Text>
                </View>
              </View>
            </View>

            {recentReceipts.length === 0 ? (
              <View style={styles.emptyStateBox}>
                <AppIcon name="arrow-down-circle-outline" size={26} color="#94A3B8" />
                <Text style={styles.emptyStateTitle}>No received payments yet</Text>
                <Text style={styles.emptyStateSubtitle}>
                  Your latest client receipts will appear here
                </Text>
              </View>
            ) : (
              <View style={styles.recentList}>
                {recentReceipts.map((entry) => {
                  const sId = entry.site_id || entry.siteId;
                  const sName = data.sites.find((s) => s.id === sId)?.name || 'Site';
                  const partyName = entry.party || 'Client';
                  const narration = extractPaymentNarration(
                    entry.description,
                    'Client Payment Received'
                  );
                  const modeVisual = getPaymentModeVisual(entry.mode);
                  const rawDateStr = String(entry.date || '').slice(0, 10);
                  let dateLabel = rawDateStr;
                  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDateStr)) {
                    const [dy, dm, dd] = rawDateStr.split('-').map(Number);
                    dateLabel = new Date(dy, dm - 1, dd).toLocaleDateString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    });
                  }

                  return (
                    <View key={entry.id} style={styles.recentItemCard}>
                      <View style={styles.recentTopRow}>
                        <View style={styles.recentTopLeft}>
                          <View style={styles.recentDatePill}>
                            <Text style={styles.recentItemDate}>{dateLabel}</Text>
                          </View>
                          <Text style={styles.recentItemName} numberOfLines={1}>
                            {partyName}
                            <Text style={styles.recentItemSite}> · {sName}</Text>
                          </Text>
                        </View>

                        <View style={styles.recentItemRight}>
                          <Text style={styles.recentItemAmount}>+{money(entry.amount)}</Text>
                          <View
                            style={[
                              styles.modeBadge,
                              { backgroundColor: modeVisual.bg, borderColor: modeVisual.border },
                            ]}
                          >
                            <Text style={[styles.modeBadgeText, { color: modeVisual.color }]}>
                              {modeVisual.label}
                            </Text>
                          </View>
                        </View>
                      </View>

                      {narration ? (
                        <View style={styles.recentNarrationBox}>
                          <Text style={styles.recentNarrationText} numberOfLines={2}>
                            {narration}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </Card>
        </View>
      </ScrollView>

      {/* Floating Dropdown Overlay Modal */}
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
                    const sf = siteSummary(s, data.attendance, data.entries);
                    const due = Number(sf.ownerBalance || 0);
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
                            {s.owner_name || s.address ? (
                              <Text style={styles.dropdownItemSub} numberOfLines={1}>
                                {[s.owner_name, s.address].filter(Boolean).join(' · ')}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                        <View style={styles.dropdownItemRight}>
                          {due > 0 && (
                            <Text style={styles.dueMiniTag}>Due {money(due)}</Text>
                          )}
                          {selected && <AppIcon name="checkmark" size={16} color="#1D4ED8" />}
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )
            )}

            {openDropdown === 'MODE' && (
              <ScrollView
                style={styles.dropdownScroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {PAYMENT_OPTIONS.map((m) => {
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
                          color={selected ? '#1D4ED8' : '#64748B'}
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
                      {selected && <AppIcon name="checkmark" size={16} color="#1D4ED8" />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {isFormCalendarOpen && (
        <CalendarPickerModal
          visible={isFormCalendarOpen}
          title="Select Receipt Date"
          selectedDate={formDate}
          onSelect={(d) => {
            if (d) setFormDate(d);
            setIsFormCalendarOpen(false);
          }}
          onClose={() => setIsFormCalendarOpen(false)}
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
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  formSubtitle: { fontSize: 12, color: '#64748B', marginTop: 1 },
  formBody: { gap: 12 },
  inputGroup: { gap: 6 },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#334155' },

  responsiveRow: { gap: 12, width: '100%' },
  twoColRow: { flexDirection: 'row', gap: 10, width: '100%' },
  halfCol: { flex: 1, minWidth: 0 },

  // Dropdown Trigger & Floating Modal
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
  dropdownScroll: { maxHeight: 216 },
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
  dropdownItemSelected: { backgroundColor: '#EFF6FF' },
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
  dropdownItemText: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  dropdownItemTextSelected: { color: '#1D4ED8' },
  dropdownItemSub: { fontSize: 11, color: '#64748B', marginTop: 1 },
  dueMiniTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },

  // Inputs & Date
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
  datePickerBtnText: { fontSize: 14, color: '#0F172A', fontWeight: '600' },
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
  amountCurrencyPrefix: { fontSize: 18, fontWeight: '800', color: '#2563EB' },
  amountInput: {
    flex: 1,
    height: 42,
    fontSize: 18,
    fontWeight: '800',
    color: '#2563EB',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },

  // Action Buttons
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
  formCancelBtnText: { fontSize: 14, fontWeight: '700', color: '#475569' },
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
  formSaveBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },

  // Recent Receipts Card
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
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentTitle: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  recentSubtitle: { fontSize: 11, color: '#64748B' },
  recentCountBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  recentCountText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  emptyStateBox: {
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  emptyStateTitle: { fontSize: 13, fontWeight: '700', color: '#475569' },
  emptyStateSubtitle: { fontSize: 11, color: '#94A3B8' },
  recentList: { gap: 5 },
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
    alignItems: 'flex-start',
  },
  recentItemName: { fontSize: 12, fontWeight: '700', color: '#0F172A' },
  recentItemSite: { fontSize: 11, fontWeight: '500', color: '#64748B' },
  recentDatePill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  recentItemDate: { fontSize: 9.5, fontWeight: '600', color: '#475569' },
  recentNarrationBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  recentNarrationText: {
    fontSize: 10.5,
    color: '#334155',
    fontWeight: '500',
    lineHeight: 14,
  },
  recentItemRight: { alignItems: 'flex-end', gap: 2, flexShrink: 0 },
  recentItemAmount: { fontSize: 12.5, fontWeight: '800', color: '#16A34A' },
  modeBadge: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, borderWidth: 1 },
  modeBadgeText: { fontSize: 9, fontWeight: '700' },
});
