import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Keyboard,
  Modal,
  Platform,
  useWindowDimensions,
  Image,
} from 'react-native';
import { AppIcon } from '../icons/AppIcon';
import { WorkerDefaultAvatar } from '../icons/WorkerDefaultAvatar';
import { TopNavBar } from '../common/TopNavBar';
import { FormSpec, Snapshot } from '../../types';
import { CalendarPickerModal } from '../common/CalendarPickerModal';
import { DropdownSearchInput } from '../common/DropdownSearchInput';
import { today } from '../../forms';
import { showToast } from '../../context/ToastContext';

export interface AttendanceModalProps {
  spec: FormSpec;
  data: Snapshot;
  busy: boolean;
  error?: string;
  onClose: () => void;
  onSave: (values: Record<string, string>) => void;
}

type StatusUnit = '1' | '0.5' | '0';
type DropdownKind = 'WORKER' | 'SITE' | 'STATUS';

interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const STATUS_OPTIONS: Array<{
  key: StatusUnit;
  label: string;
  icon: 'checkmark-circle' | 'time' | 'close-circle';
  color: string;
  bg: string;
  border: string;
}> = [
  {
    key: '1',
    label: 'Present',
    icon: 'checkmark-circle',
    color: '#16A34A',
    bg: '#F0FDF4',
    border: '#BBF7D0',
  },
  {
    key: '0.5',
    label: 'Half Day',
    icon: 'time',
    color: '#D97706',
    bg: '#FFFBEB',
    border: '#FDE68A',
  },
  {
    key: '0',
    label: 'Absent',
    icon: 'close-circle',
    color: '#DC2626',
    bg: '#FEF2F2',
    border: '#FECACA',
  },
];

export function AttendanceModal({
  spec,
  data,
  busy,
  onClose,
  onSave,
}: AttendanceModalProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isDesktop = windowWidth > 768;

  const isCorrection = spec.title.toLowerCase().includes('correct');
  const isWorkerLocked = Boolean(
    spec.initial.locked_worker_id ||
    (spec.fields && spec.fields.find((f) => f.key === 'worker_id')?.options?.length === 1) ||
    spec.entity_id
  );

  // Form State
  const [siteId, setSiteId] = useState<string>(
    spec.initial.site_id || data.sites[0]?.id || ''
  );
  const [workerId, setWorkerId] = useState<string>(
    spec.initial.worker_id || data.workers.find((w) => w.active)?.id || ''
  );
  const [date, setDate] = useState<string>(spec.initial.date || today());
  const [units, setUnits] = useState<StatusUnit>((spec.initial.units as StatusUnit) || '1');
  const initialOtHours = useMemo(() => {
    const mins = Number(spec.initial.overtime_minutes || 0);
    return mins > 0 ? String(Math.round(mins / 60)) : '';
  }, [spec.initial.overtime_minutes]);
  const [otHours, setOtHours] = useState<string>(initialOtHours);
  const [notes, setNotes] = useState<string>(spec.initial.notes || '');

  // Dropdown & Calendar State
  const [openDropdown, setOpenDropdown] = useState<DropdownKind | null>(null);
  const [workerSearch, setWorkerSearch] = useState('');
  const [dropdownAnchor, setDropdownAnchor] = useState<AnchorRect | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  useEffect(() => {
    if (openDropdown !== 'WORKER') {
      setWorkerSearch('');
    }
  }, [openDropdown]);

  const workerTriggerRef = useRef<View>(null);
  const siteTriggerRef = useRef<View>(null);
  const statusTriggerRef = useRef<View>(null);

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
            y: Math.round(windowHeight * 0.3),
            width: Math.min(windowWidth - 32, 520),
            height: 46,
          });
        }
        setOpenDropdown(kind);
      });
    } else {
      setDropdownAnchor({
        x: 16,
        y: Math.round(windowHeight * 0.3),
        width: Math.min(windowWidth - 32, 520),
        height: 46,
      });
      setOpenDropdown(kind);
    }
  };

  const menuPositionStyle = useMemo(() => {
    if (!dropdownAnchor) return {};
    const maxMenuH = openDropdown === 'WORKER' ? 280 : 220;
    const minW = openDropdown === 'STATUS' ? 165 : openDropdown === 'WORKER' ? 220 : dropdownAnchor.width;
    const menuWidth = Math.min(windowWidth - 16, Math.max(dropdownAnchor.width, minW));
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

  const handleOtHoursChange = (text: string) => {
    const digitsOnly = text.replace(/[^0-9]/g, '');
    if (!digitsOnly) {
      setOtHours('');
      return;
    }
    const val = parseInt(digitsOnly, 10);
    if (val > 16) {
      showToast('Maximum 16 hours overtime allowed', 'w');
      setOtHours('16');
      return;
    }
    setOtHours(String(val));
  };

  const activeWorkers = useMemo(
    () => (data.workers || []).filter((w) => w.active),
    [data.workers]
  );

  const selectedSite = useMemo(
    () => data.sites.find((s) => s.id === siteId) || data.sites[0],
    [data.sites, siteId]
  );
  const selectedWorker = useMemo(
    () => data.workers.find((w) => w.id === workerId) || data.workers[0],
    [data.workers, workerId]
  );
  const selectedStatusObj = useMemo(
    () => STATUS_OPTIONS.find((opt) => opt.key === units) || STATUS_OPTIONS[0],
    [units]
  );

  // Check if attendance already exists for this worker on this date
  const existingAttendance = useMemo(() => {
    if (!workerId || !date) return null;
    const targetDate = String(date).slice(0, 10);
    return (
      (data.attendance || []).find(
        (a) =>
          a.worker_id === workerId &&
          String(a.date).slice(0, 10) === targetDate
      ) || null
    );
  }, [data.attendance, workerId, date]);

  useEffect(() => {
    if (existingAttendance) {
      const u = Number(existingAttendance.units);
      setUnits(u === 1 ? '1' : u === 0.5 ? '0.5' : '0');
      const otMins = Number(existingAttendance.overtime_minutes || 0);
      setOtHours(otMins > 0 ? String(Math.round(otMins / 60)) : '');
      if (existingAttendance.site_id) {
        setSiteId(existingAttendance.site_id);
      }
      setNotes(existingAttendance.notes || '');
    } else {
      setNotes('');
      setOtHours('');
    }
  }, [existingAttendance]);

  const formattedDate = useMemo(() => {
    if (!date) return 'Select Date';
    try {
      const [y, m, d] = date.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return date;
    }
  }, [date]);

  const handleSave = () => {
    if (busy) return;
    if (!siteId) {
      showToast('Please select a work site', 'e');
      return;
    }
    if (!workerId) {
      showToast('Please select a worker', 'e');
      return;
    }
    if (!date) {
      showToast('Please select a date', 'e');
      return;
    }
    if (String(date).slice(0, 10) > today()) {
      showToast('Attendance cannot be marked for future dates', 'e');
      return;
    }
    if (isCorrection && !notes.trim()) {
      showToast('Please enter a remark for updating attendance', 'e');
      return;
    }

    const parsedOtHours = units === '0' ? 0 : parseInt(otHours, 10) || 0;
    const parsedOtMinutes = parsedOtHours * 60;

    if (existingAttendance && existingAttendance.site_id === siteId) {
      const existingUnits = Number(existingAttendance.units);
      const existingOtMins = Number(existingAttendance.overtime_minutes || 0);
      const currentUnits = units === '1' ? 1 : units === '0.5' ? 0.5 : 0;
      const currentNotes = notes.trim();
      const existingNotes = (existingAttendance.notes || '').trim();

      if (
        existingUnits === currentUnits &&
        existingOtMins === parsedOtMinutes &&
        existingNotes === currentNotes &&
        !isCorrection
      ) {
        showToast('Attendance is already marked with these details', 'w');
        return;
      }
    }

    if (existingAttendance && existingAttendance.site_id !== siteId) {
      const existingUnits = Number(existingAttendance.units);
      const currentUnits = units === '1' ? 1 : units === '0.5' ? 0.5 : 0;
      if (existingUnits + currentUnits > 1.5) {
        const otherSiteName =
          data.sites.find((s) => s.id === existingAttendance.site_id)?.name || 'another site';
        showToast(`Worker is already marked on ${otherSiteName} on this date`, 'w');
        return;
      }
    }

    Keyboard.dismiss();
    onSave({
      site_id: siteId,
      worker_id: workerId,
      date,
      units,
      overtime_minutes: String(parsedOtMinutes),
      notes: notes.trim(),
    });
  };

  return (
    <View style={styles.pageRoot}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Minimal Standard Header */}
        <TopNavBar
          title={isCorrection || existingAttendance ? 'Update Attendance' : 'Mark Attendance'}
          onBack={() => !busy && onClose()}
        />

        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.scrollBody,
            isDesktop && styles.scrollBodyDesktop,
            keyboardHeight > 0 && { paddingBottom: keyboardHeight + 90 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* 1. WORKER NAME & PROFILE CARD */}
          <View style={styles.workerCard}>
            <View style={styles.workerAvatarOuter}>
              <View
                style={[
                  styles.workerAvatar,
                  selectedWorker?.photo
                    ? styles.workerAvatarPhotoWrap
                    : styles.workerAvatarFallbackWrap,
                ]}
              >
                {selectedWorker?.photo ? (
                  <Image
                    source={{ uri: selectedWorker.photo }}
                    style={styles.workerAvatarImg}
                    resizeMode="cover"
                  />
                ) : (
                  <WorkerDefaultAvatar size={42} />
                )}
              </View>
              {selectedWorker ? (
                <View
                  style={[
                    styles.workerStatusDot,
                    selectedWorker.active !== false
                      ? styles.workerStatusDotActive
                      : styles.workerStatusDotInactive,
                  ]}
                />
              ) : null}
            </View>

            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.workerName} numberOfLines={1}>
                {selectedWorker?.name || 'Select Worker'}
              </Text>
              {selectedWorker?.skill ? (
                <Text style={styles.workerSkill} numberOfLines={1}>
                  {selectedWorker.skill}
                </Text>
              ) : null}
            </View>

            {!isWorkerLocked ? (
              <View ref={workerTriggerRef} collapsable={false}>
                <Pressable
                  onPress={() => openMenu('WORKER', workerTriggerRef)}
                  style={styles.switchBtn}
                >
                  <Text style={styles.switchBtnText}>Change</Text>
                  <AppIcon
                    name={openDropdown === 'WORKER' ? 'chevron-up' : 'chevron-down'}
                    size={13}
                    color="#2563EB"
                  />
                </Pressable>
              </View>
            ) : null}
          </View>

          {/* 2. FORM CARD: FULL ROW SITE + (DATE & STATUS ROW) + OVERTIME + REMARKS */}
          <View style={styles.formCard}>
            {/* Full Row Work Site Selector */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Work Site <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
              <View ref={siteTriggerRef} collapsable={false}>
                <Pressable
                  onPress={() => openMenu('SITE', siteTriggerRef)}
                  style={[
                    styles.inputBox,
                    openDropdown === 'SITE' && styles.inputBoxActive,
                  ]}
                >
                  <AppIcon name="business-outline" size={17} color="#2563EB" />
                  <Text
                    style={[
                      styles.dropdownText,
                      !selectedSite && styles.placeholderText,
                    ]}
                    numberOfLines={1}
                  >
                    {selectedSite?.name || 'Select work site'}
                  </Text>
                  <AppIcon
                    name={openDropdown === 'SITE' ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color="#64748B"
                  />
                </Pressable>
              </View>
            </View>

            {/* Date & Status Single Row */}
            <View style={styles.twoColRow}>
              <View style={[styles.fieldGroup, styles.halfCol]}>
                <Text style={styles.fieldLabel}>Date <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                <Pressable
                  onPress={() => setIsCalendarOpen(true)}
                  style={styles.inputBox}
                >
                  <AppIcon name="calendar-outline" size={16} color="#2563EB" />
                  <Text style={styles.dropdownText} numberOfLines={1}>
                    {formattedDate}
                  </Text>
                </Pressable>
              </View>

              <View style={[styles.fieldGroup, styles.halfCol]}>
                <Text style={styles.fieldLabel}>Status <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                <View ref={statusTriggerRef} collapsable={false}>
                  <Pressable
                    onPress={() => openMenu('STATUS', statusTriggerRef)}
                    style={[
                      styles.inputBox,
                      {
                        backgroundColor: selectedStatusObj.bg,
                        borderColor: selectedStatusObj.border,
                      },
                    ]}
                  >
                    <AppIcon
                      name={selectedStatusObj.icon}
                      size={16}
                      color={selectedStatusObj.color}
                    />
                    <Text
                      style={[
                        styles.dropdownText,
                        { color: selectedStatusObj.color, fontWeight: '700' },
                      ]}
                      numberOfLines={1}
                    >
                      {selectedStatusObj.label}
                    </Text>
                    <AppIcon
                      name={openDropdown === 'STATUS' ? 'chevron-up' : 'chevron-down'}
                      size={15}
                      color={selectedStatusObj.color}
                    />
                  </Pressable>
                </View>
              </View>
            </View>

            {/* Overtime (Hours) */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Overtime (Hours)</Text>
              <View
                style={[
                  styles.inputBox,
                  units === '0' && styles.inputBoxDisabled,
                ]}
              >
                <AppIcon name="time-outline" size={17} color="#D97706" />
                <TextInput
                  value={units === '0' ? '0' : otHours}
                  onChangeText={handleOtHoursChange}
                  onFocus={() => scrollInputIntoView(180)}
                  editable={units !== '0'}
                  placeholder="0"
                  keyboardType="number-pad"
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
                <Text style={styles.otUnitText}>Hrs</Text>
              </View>
            </View>

            {/* Remarks / Note */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                {isCorrection ? (<>Remarks (Required) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></>) : 'Remarks'}
              </Text>
              <View style={styles.inputBox}>
                <AppIcon name="chatbox-ellipses-outline" size={16} color="#64748B" />
                <TextInput
                  value={notes}
                  onChangeText={setNotes}
                  onFocus={() => scrollInputIntoView(260)}
                  placeholder={
                    isCorrection
                      ? 'Reason for updating attendance...'
                      : 'Add remark if any (optional)...'
                  }
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
              </View>
            </View>
          </View>
        </ScrollView>

        {/* Sticky Equal-Width Footer */}
        <View style={styles.footer}>
          <View style={styles.footerBtns}>
            <Pressable
              onPress={() => !busy && onClose()}
              disabled={busy}
              style={styles.cancelBtn}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </Pressable>

            <Pressable
              onPress={handleSave}
              disabled={busy}
              style={({ pressed }) => [
                styles.saveBtn,
                busy && { opacity: 0.6 },
                pressed && !busy && { opacity: 0.9 },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.saveBtnText}>
                  {isCorrection || existingAttendance
                    ? 'Update Attendance'
                    : 'Save Attendance'}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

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
                <Text style={styles.dropdownEmptyText}>No sites available.</Text>
              ) : (
                <ScrollView
                  style={styles.dropdownScroll}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                >
                  {data.sites.map((s) => {
                    const selected = s.id === siteId;
                    return (
                      <Pressable
                        key={s.id}
                        onPress={() => {
                          setSiteId(String(s.id));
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

            {openDropdown === 'WORKER' && (() => {
              const q = workerSearch.trim().toLowerCase();
              const filtered = q
                ? activeWorkers.filter(
                    (w) =>
                      (w.name || '').toLowerCase().includes(q) ||
                      (w.skill || '').toLowerCase().includes(q)
                  )
                : activeWorkers;
              return activeWorkers.length === 0 ? (
                <Text style={styles.dropdownEmptyText}>No workers available.</Text>
              ) : (
                <>
                  <DropdownSearchInput
                    value={workerSearch}
                    onChangeText={setWorkerSearch}
                    placeholder="Search worker..."
                  />
                  {filtered.length === 0 ? (
                    <Text style={styles.dropdownEmptyText}>No matching worker found.</Text>
                  ) : (
                    <ScrollView
                      style={styles.dropdownScroll}
                      nestedScrollEnabled
                      keyboardShouldPersistTaps="handled"
                    >
                      {filtered.map((w) => {
                        const selected = w.id === workerId;
                        return (
                          <Pressable
                            key={w.id}
                            onPress={() => {
                              setWorkerId(String(w.id));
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
                                  {w.name}
                                </Text>
                                {w.skill ? (
                                  <Text style={styles.dropdownItemSub} numberOfLines={1}>
                                    {w.skill}
                                  </Text>
                                ) : null}
                              </View>
                            </View>
                            {selected && <AppIcon name="checkmark" size={16} color="#1D4ED8" />}
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  )}
                </>
              );
            })()}

            {openDropdown === 'STATUS' && (
              <View>
                {STATUS_OPTIONS.map((opt, idx) => {
                  const selected = units === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => {
                        setUnits(opt.key);
                        setOpenDropdown(null);
                      }}
                      style={[
                        styles.dropdownItem,
                        idx === STATUS_OPTIONS.length - 1 && { borderBottomWidth: 0 },
                        selected && { backgroundColor: opt.bg },
                      ]}
                    >
                      <View style={styles.dropdownItemLeft}>
                        <AppIcon name={opt.icon} size={16} color={opt.color} />
                        <Text
                          style={[
                            styles.dropdownItemText,
                            selected && { color: opt.color, fontWeight: '800' },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </View>
                      {selected && <AppIcon name="checkmark" size={16} color={opt.color} />}
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Calendar Picker Modal */}
      {isCalendarOpen && (
        <CalendarPickerModal
          visible={isCalendarOpen}
          title="Select Attendance Date"
          selectedDate={date}
          maxDate={today()}
          onSelect={(newDate) => {
            if (newDate) {
              if (newDate > today()) {
                showToast('Attendance cannot be marked for future dates', 'e');
                return;
              }
              setDate(newDate);
            }
            setIsCalendarOpen(false);
          }}
          onClose={() => setIsCalendarOpen(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pageRoot: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollBody: {
    padding: 14,
    gap: 12,
    paddingBottom: 28,
  },
  scrollBodyDesktop: {
    maxWidth: 640,
    alignSelf: 'center',
    width: '100%',
    paddingVertical: 18,
  },

  /* Worker Profile Header Card */
  workerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  workerAvatarOuter: {
    position: 'relative',
    width: 44,
    height: 44,
  },
  workerAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  workerAvatarPhotoWrap: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  workerAvatarFallbackWrap: {
    backgroundColor: '#F3F4F6',
  },
  workerAvatarImg: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  workerStatusDot: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  workerStatusDotActive: {
    backgroundColor: '#10B981',
  },
  workerStatusDotInactive: {
    backgroundColor: '#94A3B8',
  },
  workerName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  workerSkill: {
    fontSize: 12.5,
    fontWeight: '500',
    color: '#64748B',
    marginTop: 2,
  },
  switchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  switchBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },

  /* Form Card */
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  halfCol: {
    flex: 1,
    minWidth: 0,
  },
  inputBox: {
    height: 44,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    gap: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  inputBoxActive: {
    borderColor: '#2563EB',
    backgroundColor: '#FFFFFF',
  },
  inputBoxDisabled: {
    opacity: 0.6,
    backgroundColor: '#F1F5F9',
  },
  dropdownText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  placeholderText: {
    color: '#94A3B8',
    fontWeight: '500',
  },
  textInput: {
    flex: 1,
    height: 40,
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  otUnitText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
  },

  /* Floating Dropdown Modal */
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
  dropdownItemText: {
    fontSize: 13.5,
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

  /* Sticky Footer */
  footer: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 20 : 14,
  },
  footerBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  cancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  saveBtn: {
    flex: 1,
    height: 46,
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
  saveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
