import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Platform,
  Image,
  SafeAreaView,
  Modal,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { WorkerDefaultAvatar } from '../../components/icons/WorkerDefaultAvatar';
import { Snapshot, Row } from '../../types';
import { today } from '../../forms';
import { sortByName } from '../../finance';
import { useLanguage } from '../../i18n';
import { useAuth } from '../../context/AuthContext';
import { showToast } from '../../context/ToastContext';
import { request, commandKey } from '../../api';
import { CalendarPickerModal } from '../../components/common/CalendarPickerModal';

export interface BulkAttendancePageProps {
  data: Snapshot;
  initialSiteId?: string;
  siteId?: string;
  onBack: () => void;
  onRefresh?: () => void;
  onBulkAttendanceSaved?: (records: Row[]) => void;
  refreshing?: boolean;
}

type AttendanceStatus = 'PRESENT' | 'HALF_DAY' | 'ABSENT';
type AttendanceFilterTab = 'ALL' | 'PRESENT' | 'HALF_DAY' | 'ABSENT';

interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const ATTENDANCE_STATUS_OPTIONS: Array<{
  key: AttendanceStatus;
  label: string;
  icon: 'checkmark-circle' | 'close-circle' | 'time';
  color: string;
  bg: string;
  border: string;
}> = [
  {
    key: 'PRESENT',
    label: 'Present',
    icon: 'checkmark-circle',
    color: '#059669',
    bg: '#EBFBF2',
    border: '#86EFAC',
  },
  {
    key: 'ABSENT',
    label: 'Absent',
    icon: 'close-circle',
    color: '#DC2626',
    bg: '#FEE2E2',
    border: '#FCA5A5',
  },
  {
    key: 'HALF_DAY',
    label: 'Half Day',
    icon: 'time',
    color: '#D97706',
    bg: '#FEF9C3',
    border: '#FDE047',
  },
];

// Format date to match format: e.g. "Thu, 23 Oct 2025"
const formatScreenshotDate = (dateStr: string): string => {
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
};

export function BulkAttendancePage({
  data,
  initialSiteId,
  siteId,
  onBack,
  onRefresh,
  onBulkAttendanceSaved,
  refreshing = false,
}: BulkAttendancePageProps) {
  const { t } = useLanguage();
  const { token } = useAuth();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const effectiveSiteId = siteId || initialSiteId;

  // Selected Site
  const [selectedSiteId, setSelectedSiteId] = useState<string>(() => {
    if (effectiveSiteId && data.sites.some((s) => s.id === effectiveSiteId)) {
      return effectiveSiteId;
    }
    return data.sites[0]?.id || '';
  });

  // Selected Date (defaults to today)
  const [selectedDate, setSelectedDate] = useState<string>(today());

  // Locally saved status in this session (workerId -> AttendanceStatus)
  const [locallySavedStatus, setLocallySavedStatus] = useState<Record<string, AttendanceStatus>>({});

  // Active Filter Tab: 'ALL' | 'PRESENT' | 'HALF_DAY' | 'ABSENT'
  const [activeFilter, setActiveFilter] = useState<AttendanceFilterTab>('ALL');

  // Modals state
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Anchored status dropdown state
  const [openStatusWorkerId, setOpenStatusWorkerId] = useState<string | null>(null);
  const [statusMenuAnchor, setStatusMenuAnchor] = useState<AnchorRect | null>(null);
  const statusTriggerRefs = useRef<Record<string, View | null>>({});

  // Anchored site dropdown state
  const [siteMenuOpen, setSiteMenuOpen] = useState(false);
  const [siteMenuAnchor, setSiteMenuAnchor] = useState<AnchorRect | null>(null);
  const siteTriggerRef = useRef<View | null>(null);

  const openSiteMenu = () => {
    if (siteMenuOpen) {
      setSiteMenuOpen(false);
      return;
    }
    const node = siteTriggerRef.current;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0) {
          setSiteMenuAnchor({ x, y, width, height });
        } else {
          setSiteMenuAnchor({
            x: 16,
            y: 120,
            width: Math.min(windowWidth - 32, 600),
            height: 50,
          });
        }
        setSiteMenuOpen(true);
      });
    } else {
      setSiteMenuAnchor({
        x: 16,
        y: 120,
        width: Math.min(windowWidth - 32, 600),
        height: 50,
      });
      setSiteMenuOpen(true);
    }
  };

  const siteMenuPositionStyle = useMemo(() => {
    if (!siteMenuAnchor) return {};
    const maxMenuH = 240;
    const menuWidth = Math.min(windowWidth - 16, Math.max(siteMenuAnchor.width, 220));
    const spaceBelow = windowHeight - (siteMenuAnchor.y + siteMenuAnchor.height);
    const left = Math.max(8, Math.min(siteMenuAnchor.x, windowWidth - menuWidth - 8));
    return {
      position: 'absolute' as const,
      top: siteMenuAnchor.y + siteMenuAnchor.height + 6,
      left,
      width: menuWidth,
      maxHeight: Math.min(maxMenuH, Math.max(120, spaceBelow - 16)),
    };
  }, [siteMenuAnchor, windowWidth, windowHeight]);

  // Preserve existing overtime/notes when updating an already-marked worker
  const [overtimeMinutes, setOvertimeMinutes] = useState<Record<string, number>>({});
  const [workerNotes, setWorkerNotes] = useState<Record<string, string>>({});

  // Active workers list
  const activeWorkers = useMemo(() => {
    return sortByName((data.workers || []).filter((w) => w.active));
  }, [data.workers]);

  // Selected site object
  const currentSite = useMemo(() => {
    return data.sites.find((s) => s.id === selectedSiteId) || data.sites[0];
  }, [data.sites, selectedSiteId]);

  // Map of worker attendance status: workerId -> 'PRESENT' | 'HALF_DAY' | 'ABSENT'
  const [workerStatus, setWorkerStatus] = useState<Record<string, AttendanceStatus>>({});
  const [initialStatusSnapshot, setInitialStatusSnapshot] = useState<Record<string, AttendanceStatus>>({});

  // Reset local saved statuses and selection when site or date changes
  useEffect(() => {
    setLocallySavedStatus({});
    setSelectedWorkerIds(new Set());
  }, [selectedSiteId, selectedDate]);

  // Map of truly marked/saved worker statuses for this site & date (unmarked workers are NOT in this map)
  const savedStatusByWorker = useMemo(() => {
    const map: Record<string, AttendanceStatus> = {};
    (data.attendance || []).forEach((a) => {
      if (
        a.site_id === selectedSiteId &&
        String(a.date).slice(0, 10) === selectedDate
      ) {
        const u = Number(a.units);
        map[a.worker_id] = u === 1 ? 'PRESENT' : u === 0.5 ? 'HALF_DAY' : 'ABSENT';
      }
    });
    Object.entries(locallySavedStatus).forEach(([wId, st]) => {
      map[wId] = st;
    });
    return map;
  }, [data.attendance, selectedSiteId, selectedDate, locallySavedStatus]);

  // Set of worker IDs that already have an attendance record for this site & date
  const markedWorkerIdSet = useMemo(() => {
    return new Set(Object.keys(savedStatusByWorker));
  }, [savedStatusByWorker]);

  // Map of worker IDs already marked on ANOTHER site on the selected date
  const otherSiteAttendanceByWorker = useMemo(() => {
    const map: Record<string, { siteName: string; units: number; siteId: string }> = {};
    (data.attendance || []).forEach((a) => {
      if (
        a.site_id !== selectedSiteId &&
        String(a.date).slice(0, 10) === selectedDate
      ) {
        const siteObj = data.sites.find((s) => s.id === a.site_id);
        map[a.worker_id] = {
          siteName: siteObj?.name || 'Other Site',
          units: Number(a.units || 0),
          siteId: a.site_id,
        };
      }
    });
    return map;
  }, [data.attendance, selectedSiteId, selectedDate, data.sites]);

  const otherSiteWorkerNames = useMemo(() => {
    return activeWorkers
      .filter((w) => otherSiteAttendanceByWorker[w.id])
      .map((w) => w.name);
  }, [activeWorkers, otherSiteAttendanceByWorker]);

  const alreadyMarkedCountOnThisSite = useMemo(() => {
    return activeWorkers.filter((w) => markedWorkerIdSet.has(w.id)).length;
  }, [activeWorkers, markedWorkerIdSet]);

  // Reset filter to ALL when site or date changes
  useEffect(() => {
    setActiveFilter('ALL');
  }, [selectedSiteId, selectedDate]);

  // Set of selected worker IDs (starts empty - selected only when user manually checks or taps Select All)
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<Set<string>>(() => new Set<string>());

  // Load existing records whenever selectedSiteId, selectedDate, or server attendance changes
  useEffect(() => {
    const statusMap: Record<string, AttendanceStatus> = {};
    const otMap: Record<string, number> = {};
    const notesMap: Record<string, string> = {};

    activeWorkers.forEach((w) => {
      const record = (data.attendance || []).find(
        (a) =>
          a.site_id === selectedSiteId &&
          a.worker_id === w.id &&
          String(a.date).slice(0, 10) === selectedDate
      );

      if (record) {
        if (Number(record.units) === 1) {
          statusMap[w.id] = 'PRESENT';
        } else if (Number(record.units) === 0.5) {
          statusMap[w.id] = 'HALF_DAY';
        } else {
          statusMap[w.id] = 'ABSENT';
        }
        otMap[w.id] = Number(record.overtime_minutes || 0);
        notesMap[w.id] = record.notes || '';
      } else {
        statusMap[w.id] = 'PRESENT';
        otMap[w.id] = 0;
        notesMap[w.id] = '';
      }
    });

    setWorkerStatus(statusMap);
    setInitialStatusSnapshot({ ...statusMap });
    setOvertimeMinutes(otMap);
    setWorkerNotes(notesMap);
  }, [selectedSiteId, selectedDate, data.attendance, activeWorkers]);

  // Count metrics for the filter tabs (ONLY truly marked/saved workers count in Present/Absent/Half Day)
  const allCount = activeWorkers.length;

  const presentCount = useMemo(() => {
    return activeWorkers.filter((w) => savedStatusByWorker[w.id] === 'PRESENT').length;
  }, [activeWorkers, savedStatusByWorker]);

  const absentCount = useMemo(() => {
    return activeWorkers.filter((w) => savedStatusByWorker[w.id] === 'ABSENT').length;
  }, [activeWorkers, savedStatusByWorker]);

  const halfDayCount = useMemo(() => {
    return activeWorkers.filter((w) => savedStatusByWorker[w.id] === 'HALF_DAY').length;
  }, [activeWorkers, savedStatusByWorker]);

  // Filtered workers list based on active tab (unmarked/pending workers float to top in ALL)
  const displayedWorkers = useMemo(() => {
    const filtered = activeWorkers.filter((w) => {
      const savedStatus = savedStatusByWorker[w.id];

      if (activeFilter === 'PRESENT') return savedStatus === 'PRESENT';
      if (activeFilter === 'ABSENT') return savedStatus === 'ABSENT';
      if (activeFilter === 'HALF_DAY') return savedStatus === 'HALF_DAY';
      return true;
    });

    if (activeFilter === 'ALL') {
      return [...filtered].sort((a, b) => {
        const aMarked = savedStatusByWorker[a.id] ? 1 : 0;
        const bMarked = savedStatusByWorker[b.id] ? 1 : 0;
        return aMarked - bMarked;
      });
    }
    return filtered;
  }, [activeWorkers, savedStatusByWorker, activeFilter]);

  // Toggle selection for a single worker
  const handleToggleWorker = (workerId: string) => {
    setSelectedWorkerIds((prev) => {
      const next = new Set(prev);
      if (next.has(workerId)) {
        next.delete(workerId);
      } else {
        next.add(workerId);
      }
      return next;
    });
  };

  // Toggle Select All for currently displayed workers
  const selectedDisplayedWorkers = useMemo(() => {
    return displayedWorkers.filter((w) => selectedWorkerIds.has(w.id));
  }, [displayedWorkers, selectedWorkerIds]);

  const isAllDisplayedSelected = useMemo(() => {
    if (displayedWorkers.length === 0) return false;
    return selectedDisplayedWorkers.length === displayedWorkers.length;
  }, [displayedWorkers, selectedDisplayedWorkers]);

  const handleToggleSelectAll = () => {
    if (isAllDisplayedSelected) {
      setSelectedWorkerIds((prev) => {
        const next = new Set(prev);
        displayedWorkers.forEach((w) => next.delete(w.id));
        return next;
      });
    } else {
      setSelectedWorkerIds((prev) => {
        const next = new Set(prev);
        displayedWorkers.forEach((w) => next.add(w.id));
        return next;
      });
    }
  };

  // Set worker attendance status from dropdown & auto-check for saving
  const handleSelectWorkerStatus = (workerId: string, next: AttendanceStatus) => {
    setWorkerStatus((prev) => ({ ...prev, [workerId]: next }));
    setSelectedWorkerIds((prev) => {
      if (prev.has(workerId)) return prev;
      const updated = new Set(prev);
      updated.add(workerId);
      return updated;
    });
    setOpenStatusWorkerId(null);
  };

  const openStatusMenu = (workerId: string) => {
    if (openStatusWorkerId === workerId) {
      setOpenStatusWorkerId(null);
      return;
    }
    const node = statusTriggerRefs.current[workerId];
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0) {
          setStatusMenuAnchor({ x, y, width, height });
        } else {
          setStatusMenuAnchor({
            x: Math.max(16, windowWidth - 180),
            y: Math.round(windowHeight * 0.4),
            width: 150,
            height: 38,
          });
        }
        setOpenStatusWorkerId(workerId);
      });
    } else {
      setStatusMenuAnchor({
        x: Math.max(16, windowWidth - 180),
        y: Math.round(windowHeight * 0.4),
        width: 150,
        height: 38,
      });
      setOpenStatusWorkerId(workerId);
    }
  };

  const statusMenuPositionStyle = useMemo(() => {
    if (!statusMenuAnchor) return {};
    const menuWidth = Math.max(statusMenuAnchor.width, 152);
    const estHeight = 148;
    const spaceBelow = windowHeight - (statusMenuAnchor.y + statusMenuAnchor.height);
    const openUpward = spaceBelow < estHeight + 16 && statusMenuAnchor.y > spaceBelow;
    const preferredLeft = statusMenuAnchor.x + statusMenuAnchor.width - menuWidth;
    const left = Math.max(8, Math.min(preferredLeft, windowWidth - menuWidth - 8));
    if (openUpward) {
      return {
        position: 'absolute' as const,
        bottom: Math.max(12, windowHeight - statusMenuAnchor.y + 4),
        left,
        width: menuWidth,
      };
    }
    return {
      position: 'absolute' as const,
      top: statusMenuAnchor.y + statusMenuAnchor.height + 4,
      left,
      width: menuWidth,
    };
  }, [statusMenuAnchor, windowHeight, windowWidth]);

  // Save attendance to backend (strictly ONLY for checked/selected workers)
  const handleSaveAttendance = async () => {
    if (!token) {
      showToast('Please login to save attendance', 'w');
      return;
    }
    if (!selectedSiteId) {
      showToast('Please select a work site', 'w');
      return;
    }

    const targets = selectedDisplayedWorkers;

    if (targets.length === 0) {
      showToast('Please tick at least one worker to save attendance', 'w');
      return;
    }

    if (selectedDate > today()) {
      showToast('Attendance cannot be marked for future dates', 'w');
      return;
    }

    // 1. Validation: prevent marking attendance that would exceed 1.5 units across sites on the same date
    for (const worker of targets) {
      const otherInfo = otherSiteAttendanceByWorker[worker.id];
      const status = workerStatus[worker.id] || 'PRESENT';
      const units = status === 'PRESENT' ? 1 : status === 'HALF_DAY' ? 0.5 : 0;
      if (otherInfo && otherInfo.units + units > 1.5) {
        showToast(
          `⚠️ ${worker.name} is already marked on ${otherInfo.siteName} today`,
          'w'
        );
        return;
      }
    }

    // 2. Check if all selected workers already have the exact same attendance marked on this site
    const allAlreadyMarkedSame = targets.every((worker) => {
      const savedStatus = savedStatusByWorker[worker.id];
      const currentStatus = workerStatus[worker.id] || 'PRESENT';
      return Boolean(savedStatus && savedStatus === currentStatus);
    });

    if (allAlreadyMarkedSame) {
      const count = targets.length;
      showToast(
        count === 1
          ? `⚠️ ${targets[0].name}'s attendance is already marked for today`
          : `⚠️ Attendance is already marked for selected workers today`,
        'w'
      );
      return;
    }

    setIsSaving(true);
    try {
      const items = targets.map((worker) => {
        const status = workerStatus[worker.id] || 'PRESENT';
        const units = status === 'PRESENT' ? 1 : status === 'HALF_DAY' ? 0.5 : 0;
        const ot = status === 'ABSENT' ? 0 : overtimeMinutes[worker.id] || 0;
        const notes = workerNotes[worker.id] || '';
        return {
          worker_id: worker.id,
          units,
          overtime_minutes: ot,
          notes,
        };
      });

      let savedRecords: Row[] = [];

      try {
        // Single atomic batch API call (10x faster than per-worker sequential calls)
        const bulkRes = await request('/commands', token, {
          action: 'attendance.bulkSave',
          data: {
            site_id: selectedSiteId,
            date: selectedDate,
            items,
          },
          key: commandKey(),
        });
        if (Array.isArray(bulkRes?.records)) {
          savedRecords = bulkRes.records;
        }
      } catch (bulkErr: any) {
        // Graceful fallback if connected to an older deployed API that doesn't support bulkSave yet
        if (bulkErr?.status === 400) {
          const results = await Promise.all(
            items.map((item) =>
              request('/commands', token, {
                action: 'attendance.save',
                data: {
                  site_id: selectedSiteId,
                  worker_id: item.worker_id,
                  date: selectedDate,
                  units: item.units,
                  overtime_minutes: item.overtime_minutes,
                  notes: item.notes,
                },
                key: commandKey(),
              })
            )
          );
          savedRecords = results.map((r) => r?.record).filter(Boolean);
        } else {
          throw bulkErr;
        }
      }

      // Record saved statuses locally so tabs & counts update immediately
      setLocallySavedStatus((prev) => {
        const next = { ...prev };
        targets.forEach((w) => {
          next[w.id] = workerStatus[w.id] || 'PRESENT';
        });
        return next;
      });

      setInitialStatusSnapshot({ ...workerStatus });
      setSelectedWorkerIds(new Set());

      if (savedRecords.length > 0 && onBulkAttendanceSaved) {
        onBulkAttendanceSaved(savedRecords);
      } else if (onRefresh) {
        // Silent/non-blocking refresh so user doesn't wait for full snapshot
        onRefresh();
      }

      showToast(
        `Attendance saved for ${targets.length} selected worker${targets.length > 1 ? 's' : ''}!`,
        's'
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to save attendance', 'e');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeContainer}>
      {/* 1. APP-MATCHING CLEAN HEADER */}
      <View style={styles.header}>
        <Pressable
          style={({ pressed }) => [styles.headerBackBtn, pressed && { opacity: 0.7 }]}
          onPress={onBack}
          hitSlop={12}
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={22} color="#0F172A" />
        </Pressable>

        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle}>Bulk Attendance</Text>
          <Text style={styles.headerSubtitle}>
            Mark attendance for all workers
          </Text>
        </View>

        <View style={{ width: 40 }} />
      </View>

      {/* 2. BODY CONTENT */}
      <View style={styles.sheetContainer}>
        {/* WORK SITE DROPDOWN (BHIM-style Floating Card) */}
        <View ref={siteTriggerRef} collapsable={false}>
          <Pressable
            onPress={openSiteMenu}
            style={({ pressed }) => [
              styles.selectorInputBox,
              siteMenuOpen && styles.selectorInputBoxActive,
              pressed && { opacity: 0.9 },
            ]}
          >
            <Ionicons name="business-outline" size={20} color="#2563EB" />
            <Text style={styles.selectorInputText} numberOfLines={1}>
              {currentSite?.name || 'Select Work Site'}
            </Text>
            <Ionicons
              name={siteMenuOpen ? 'chevron-up' : 'chevron-down'}
              size={18}
              color="#64748B"
            />
          </Pressable>
        </View>

        {/* DATE SELECTOR */}
        <Pressable
          style={({ pressed }) => [styles.selectorInputBox, pressed && { opacity: 0.85 }]}
          onPress={() => setIsCalendarOpen(true)}
        >
          <Ionicons name="calendar-outline" size={20} color="#2563EB" />
          <Text style={styles.selectorInputText} numberOfLines={1}>
            {formatScreenshotDate(selectedDate)}
          </Text>
          <Ionicons name="chevron-down" size={16} color="#64748B" />
        </Pressable>

        {/* FILTER TABS ROW (4 Clean Tabs - Numbers removed as per request) */}
        <View style={styles.filterTabsWrapper}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterTabsScroll}
          >
            {/* All Tab */}
            <Pressable
              style={[
                styles.filterTabPill,
                activeFilter === 'ALL' ? styles.filterTabPillActive : styles.filterTabPillInactive,
              ]}
              onPress={() => setActiveFilter('ALL')}
            >
              <Text
                style={[
                  styles.filterTabLabel,
                  activeFilter === 'ALL' ? styles.filterTabLabelActive : styles.filterTabLabelInactive,
                ]}
              >
                All
              </Text>
            </Pressable>

            {/* Present Tab */}
            <Pressable
              style={[
                styles.filterTabPill,
                activeFilter === 'PRESENT' ? styles.filterTabPillActive : styles.filterTabPillInactive,
              ]}
              onPress={() => setActiveFilter('PRESENT')}
            >
              <Text
                style={[
                  styles.filterTabLabel,
                  activeFilter === 'PRESENT' ? styles.filterTabLabelActive : styles.filterTabLabelInactive,
                ]}
              >
                Present
              </Text>
            </Pressable>

            {/* Half Day Tab */}
            <Pressable
              style={[
                styles.filterTabPill,
                activeFilter === 'HALF_DAY' ? styles.filterTabPillActive : styles.filterTabPillInactive,
              ]}
              onPress={() => setActiveFilter('HALF_DAY')}
            >
              <Text
                style={[
                  styles.filterTabLabel,
                  activeFilter === 'HALF_DAY' ? styles.filterTabLabelActive : styles.filterTabLabelInactive,
                ]}
              >
                Half Day
              </Text>
            </Pressable>

            {/* Absent Tab */}
            <Pressable
              style={[
                styles.filterTabPill,
                activeFilter === 'ABSENT' ? styles.filterTabPillActive : styles.filterTabPillInactive,
              ]}
              onPress={() => setActiveFilter('ABSENT')}
            >
              <Text
                style={[
                  styles.filterTabLabel,
                  activeFilter === 'ABSENT' ? styles.filterTabLabelActive : styles.filterTabLabelInactive,
                ]}
              >
                Absent
              </Text>
            </Pressable>
          </ScrollView>
        </View>

        {/* SELECT ALL ROW */}
        {displayedWorkers.length > 0 && (
          <View style={styles.selectAllRow}>
            <Pressable
              style={styles.checkboxTouch}
              onPress={handleToggleSelectAll}
              hitSlop={8}
            >
              <View
                style={[
                  styles.checkboxSquare,
                  isAllDisplayedSelected && styles.checkboxSquareChecked,
                ]}
              >
                {isAllDisplayedSelected && (
                  <Ionicons name="checkmark" size={15} color="#FFFFFF" />
                )}
              </View>
              <Text style={styles.selectAllText}>Select All</Text>
            </Pressable>

            {selectedDisplayedWorkers.length > 0 ? (
              <View style={styles.selectedCountBadge}>
                <Text style={styles.selectedCountBadgeText}>
                  {selectedDisplayedWorkers.length} of {displayedWorkers.length} Selected
                </Text>
              </View>
            ) : (
              <Text style={styles.selectedCountMutedText}>
                0 of {displayedWorkers.length} Selected
              </Text>
            )}
          </View>
        )}

        {/* WORKER LIST */}
        <ScrollView
          style={styles.workerListScroll}
          contentContainerStyle={styles.workerListContent}
          showsVerticalScrollIndicator={false}
        >
          {displayedWorkers.length === 0 ? (
            <View style={styles.emptyListContainer}>
              <Ionicons name="people-outline" size={48} color="#94A3B8" />
              <Text style={styles.emptyListTitle}>No workers in this filter</Text>
              <Text style={styles.emptyListSub}>
                Switch to the 'All' tab to view or mark attendance.
              </Text>
            </View>
          ) : (
            displayedWorkers.map((worker) => {
              const isSelected = selectedWorkerIds.has(worker.id);
              const status = workerStatus[worker.id] || 'PRESENT';
              const isAlreadyMarked = markedWorkerIdSet.has(worker.id);

              return (
                <View key={worker.id} style={styles.workerRow}>
                  {/* Left Checkbox */}
                  <Pressable
                    style={styles.rowCheckboxArea}
                    onPress={() => handleToggleWorker(worker.id)}
                    hitSlop={8}
                  >
                    <View
                      style={[
                        styles.checkboxSquare,
                        isSelected && styles.checkboxSquareChecked,
                      ]}
                    >
                      {isSelected && (
                        <Ionicons name="checkmark" size={15} color="#FFFFFF" />
                      )}
                    </View>
                  </Pressable>

                  {/* Worker Avatar */}
                  <View style={styles.workerAvatarOuter}>
                    <View style={styles.workerAvatarCircle}>
                      {worker.photo ? (
                        <Image
                          source={{ uri: worker.photo }}
                          style={styles.workerAvatarImg}
                          resizeMode="cover"
                        />
                      ) : (
                        <WorkerDefaultAvatar size={44} />
                      )}
                    </View>
                    <View
                      style={[
                        styles.workerStatusDot,
                        worker.active !== false
                          ? styles.workerStatusDotActive
                          : styles.workerStatusDotInactive,
                      ]}
                    />
                  </View>

                  {/* Worker Info */}
                  <Pressable
                    style={styles.workerInfoCol}
                    onPress={() => handleToggleWorker(worker.id)}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.workerNameText} numberOfLines={1}>
                        {worker.name}
                      </Text>
                      {isAlreadyMarked ? (
                        <View style={styles.markedBadge}>
                          <Text style={styles.markedBadgeText}>Saved</Text>
                        </View>
                      ) : (
                        <View style={styles.pendingBadge}>
                          <Text style={styles.pendingBadgeText}>Pending</Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.workerSubRow}>
                      <Text style={styles.workerRoleText} numberOfLines={1}>
                        {worker.skill || worker.role || 'Worker'}
                      </Text>
                    </View>
                  </Pressable>

                  {/* Right Status Dropdown (Present / Absent / Half Day) */}
                  <View
                    ref={(el) => {
                      statusTriggerRefs.current[worker.id] = el;
                    }}
                    collapsable={false}
                  >
                    <Pressable
                      style={[
                        styles.statusPillBtn,
                        status === 'PRESENT' && styles.statusPillPresent,
                        status === 'HALF_DAY' && styles.statusPillHalfDay,
                        status === 'ABSENT' && styles.statusPillAbsent,
                      ]}
                      onPress={() => openStatusMenu(worker.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Select attendance status for ${worker.name}`}
                    >
                      {status === 'PRESENT' && (
                        <>
                          <Ionicons name="checkmark-circle" size={16} color="#059669" />
                          <Text style={styles.statusPillTextPresent}>Present</Text>
                        </>
                      )}
                      {status === 'HALF_DAY' && (
                        <>
                          <Ionicons name="time" size={16} color="#D97706" />
                          <Text style={styles.statusPillTextHalfDay}>Half Day</Text>
                        </>
                      )}
                      {status === 'ABSENT' && (
                        <>
                          <Ionicons name="close-circle" size={16} color="#DC2626" />
                          <Text style={styles.statusPillTextAbsent}>Absent</Text>
                        </>
                      )}
                      <Ionicons
                        name={openStatusWorkerId === worker.id ? 'chevron-up' : 'chevron-down'}
                        size={14}
                        color={
                          status === 'PRESENT'
                            ? '#047857'
                            : status === 'HALF_DAY'
                              ? '#B45309'
                              : '#DC2626'
                        }
                      />
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>

        {/* 3. BOTTOM STICKY ACTION BUTTON */}
        {displayedWorkers.length > 0 && (
          <View style={styles.bottomBarContainer}>
            <Pressable
              style={({ pressed }) => [
                styles.primaryCtaBtn,
                (isSaving || selectedDisplayedWorkers.length === 0) && styles.primaryCtaBtnDisabled,
                pressed && !isSaving && selectedDisplayedWorkers.length > 0 && { opacity: 0.9 },
              ]}
              onPress={() => handleSaveAttendance()}
              disabled={isSaving || selectedDisplayedWorkers.length === 0}
            >
              {isSaving ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.primaryCtaText}>Save Attendance</Text>
              )}
            </Pressable>
          </View>
        )}
      </View>

      {/* ATTENDANCE STATUS DROPDOWN MODAL */}
      <Modal
        transparent
        visible={openStatusWorkerId !== null}
        animationType="none"
        onRequestClose={() => setOpenStatusWorkerId(null)}
      >
        <View style={styles.statusModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpenStatusWorkerId(null)}
          />
          {openStatusWorkerId && (
            <View style={[styles.statusDropdownCard, statusMenuPositionStyle]}>
              {ATTENDANCE_STATUS_OPTIONS.map((opt, idx) => {
                const currentStatus = workerStatus[openStatusWorkerId] || 'PRESENT';
                const selected = currentStatus === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => handleSelectWorkerStatus(openStatusWorkerId, opt.key)}
                    style={[
                      styles.statusDropdownItem,
                      idx < ATTENDANCE_STATUS_OPTIONS.length - 1 && styles.statusDropdownItemBorder,
                      selected && { backgroundColor: opt.bg },
                    ]}
                  >
                    <View style={styles.statusDropdownItemLeft}>
                      <Ionicons name={opt.icon} size={17} color={opt.color} />
                      <Text
                        style={[
                          styles.statusDropdownItemText,
                          selected && { color: opt.color, fontWeight: '800' },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </View>
                    {selected && <Ionicons name="checkmark" size={16} color={opt.color} />}
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </Modal>

      {/* WORK SITE FLOATING DROPDOWN MODAL */}
      <Modal
        transparent
        visible={siteMenuOpen}
        animationType="none"
        onRequestClose={() => setSiteMenuOpen(false)}
      >
        <View style={styles.siteModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setSiteMenuOpen(false)}
          />
          <View style={[styles.siteDropdownCard, siteMenuPositionStyle]}>
            {data.sites.length === 0 ? (
              <Text style={styles.siteDropdownEmptyText}>
                No sites available. Create a site first.
              </Text>
            ) : (
              <ScrollView
                style={styles.siteDropdownScroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {sortByName(data.sites).map((s, idx) => {
                  const selected = s.id === selectedSiteId;
                  const subtitle = s.address || s.location;
                  return (
                    <Pressable
                      key={s.id}
                      onPress={() => {
                        setSelectedSiteId(String(s.id));
                        setSiteMenuOpen(false);
                      }}
                      style={[
                        styles.siteDropdownItem,
                        idx < data.sites.length - 1 && styles.siteDropdownItemBorder,
                        selected && styles.siteDropdownItemSelected,
                      ]}
                    >
                      <View style={styles.siteDropdownItemLeft}>
                        <Ionicons
                          name="business-outline"
                          size={18}
                          color={selected ? '#1D4ED8' : '#64748B'}
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.siteDropdownItemText,
                              selected && styles.siteDropdownItemTextSelected,
                            ]}
                            numberOfLines={1}
                          >
                            {s.name}
                          </Text>
                          {subtitle ? (
                            <Text style={styles.siteDropdownItemSub} numberOfLines={1}>
                              {subtitle}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {selected && <Ionicons name="checkmark" size={18} color="#1D4ED8" />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* CALENDAR PICKER MODAL */}
      <CalendarPickerModal
        visible={isCalendarOpen}
        selectedDate={selectedDate}
        maxDate={today()}
        title="Select Attendance Date"
        onSelect={(dateStr) => {
          if (dateStr > today()) {
            showToast('Cannot select a future date', 'w');
            return;
          }
          setSelectedDate(dateStr);
          setIsCalendarOpen(false);
        }}
        onClose={() => setIsCalendarOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    height: 56,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerBackBtn: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  headerTextWrap: {
    flex: 1,
    marginLeft: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  sheetContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    paddingTop: 16,
    paddingHorizontal: 16,
  },
  selectorInputBox: {
    height: 50,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    marginBottom: 10,
    position: 'relative',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  selectorInputBoxActive: {
    borderColor: '#2563EB',
    backgroundColor: '#FFFFFF',
  },
  selectorInputText: {
    flex: 1,
    marginLeft: 10,
    fontSize: 14,
    fontWeight: '600',
    color: '#1E293B',
  },
  siteModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.14)',
  },
  siteDropdownCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 18,
    elevation: 10,
  },
  siteDropdownScroll: {
    maxHeight: 236,
  },
  siteDropdownEmptyText: {
    padding: 14,
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
  siteDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  siteDropdownItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  siteDropdownItemSelected: {
    backgroundColor: '#EFF6FF',
  },
  siteDropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  siteDropdownItemText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  siteDropdownItemTextSelected: {
    color: '#1D4ED8',
  },
  siteDropdownItemSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },

  /* Filter Tabs Bar */
  filterTabsWrapper: {
    marginTop: 2,
    marginBottom: 12,
  },
  filterTabsScroll: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  filterTabPill: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterTabPillActive: {
    backgroundColor: '#2563EB',
  },
  filterTabPillPendingActive: {
    backgroundColor: '#EA580C',
  },
  filterTabPillMarkedActive: {
    backgroundColor: '#16A34A',
  },
  filterTabPillInactive: {
    backgroundColor: '#F1F5F9',
  },
  filterTabLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  filterTabLabelActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  filterTabLabelPendingActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  filterTabLabelMarkedActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  filterTabLabelInactive: {
    color: '#64748B',
  },

  selectAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingBottom: 4,
  },
  checkboxTouch: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkboxSquare: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#2563EB',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxSquareChecked: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  selectAllText: {
    marginLeft: 8,
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  selectedCountBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  selectedCountBadgeText: {
    fontSize: 11,
    color: '#2563EB',
    fontWeight: '700',
  },
  selectedCountMutedText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600',
  },

  workerListScroll: {
    flex: 1,
  },
  workerListContent: {
    paddingBottom: 16,
  },
  workerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  rowCheckboxArea: {
    paddingRight: 6,
  },
  workerAvatarOuter: {
    position: 'relative',
    width: 44,
    height: 44,
    marginLeft: 6,
    marginRight: 10,
  },
  workerAvatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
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
  workerAvatarImg: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  avatarMasonStack: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  helmetBadgeSmall: {
    position: 'absolute',
    top: -2,
    backgroundColor: '#FDE047',
    borderRadius: 8,
    padding: 2,
    zIndex: 2,
  },
  workerInfoCol: {
    flex: 1,
    justifyContent: 'center',
    paddingRight: 8,
  },
  workerNameText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  markedBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  markedBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
  },
  pendingBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  pendingBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
  },
  otherSiteBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  otherSiteBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#92400E',
  },
  bulkNoticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 8,
  },
  bulkNoticeBannerText: {
    flex: 1,
    fontSize: 12,
    color: '#1E40AF',
    fontWeight: '600',
    lineHeight: 16,
  },
  bulkWarningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 6,
  },
  bulkWarningBannerText: {
    flex: 1,
    fontSize: 12,
    color: '#92400E',
    fontWeight: '600',
    lineHeight: 16,
  },
  workerSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    gap: 6,
  },
  workerRoleText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#64748B',
  },
  overtimeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  overtimeBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#D97706',
  },
  statusPillBtn: {
    minWidth: 112,
    height: 36,
    borderRadius: 10,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    gap: 5,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  statusModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.14)',
  },
  statusDropdownCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 14,
    elevation: 10,
  },
  statusDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  statusDropdownItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  statusDropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDropdownItemText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  statusPillPresent: {
    backgroundColor: '#EBFBF2',
    borderColor: '#86EFAC',
  },
  statusPillTextPresent: {
    color: '#047857',
    fontWeight: '700',
    fontSize: 13,
  },
  statusPillHalfDay: {
    backgroundColor: '#FEF9C3',
    borderColor: '#FDE047',
  },
  statusPillTextHalfDay: {
    color: '#D97706',
    fontWeight: '700',
    fontSize: 13,
  },
  statusPillAbsent: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  statusPillTextAbsent: {
    color: '#DC2626',
    fontWeight: '700',
    fontSize: 13,
  },
  bottomBarContainer: {
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 24 : 16,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  primaryCtaBtn: {
    height: 50,
    borderRadius: 12,
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  primaryCtaBtnDisabled: {
    backgroundColor: '#94A3B8',
    shadowOpacity: 0,
    elevation: 0,
  },
  primaryCtaText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  subActionBtn: {
    marginTop: 6,
    alignItems: 'center',
  },
  subActionText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  emptyListContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  emptyListTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    marginTop: 10,
  },
  emptyListSub: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 20,
  },

  /* All Marked Card */
  allMarkedCard: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#BBF7D0',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
    marginBottom: 20,
  },
  allMarkedIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  allMarkedTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#166534',
    marginBottom: 6,
  },
  allMarkedSub: {
    fontSize: 13,
    color: '#15803D',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 16,
    paddingHorizontal: 12,
  },
  viewMarkedButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#16A34A',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  viewMarkedButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  otModalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
  },
  sitePickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  sitePickerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
  },
  otSectionLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 10,
  },
  otQuickBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  otQuickBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  otQuickBtnActive: {
    backgroundColor: '#2563EB',
  },
  otQuickBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  otQuickBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  otDoneBtn: {
    height: 44,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center',
  },
  otDoneBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
