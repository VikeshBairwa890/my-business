import * as ImagePicker from 'expo-image-picker';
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
  Platform,
  useWindowDimensions,
  Image,
  Keyboard,
} from 'react-native';
import { Colors } from '../../theme/colors';
import { AppIcon } from '../icons/AppIcon';
import { TopNavBar } from '../common/TopNavBar';
import { FormSpec, Row, Snapshot } from '../../types';
import { showToast } from '../../context/ToastContext';

export interface WorkerFormModalProps {
  spec: FormSpec;
  data: Snapshot;
  worker?: Row;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (values: Record<string, string>) => void;
  onOpenPaymentModal?: (workerId: string) => void;
  onOpenAttendanceModal?: (workerId: string) => void;
  asPage?: boolean;
}

interface SkillOption {
  id: string;
  name: string;
  icon: string;
  defaultDailyRate: number;
}

const COMMON_SKILLS: SkillOption[] = [
  { id: 'mason', name: 'Mason', icon: 'hammer-outline', defaultDailyRate: 850 },
  { id: 'helper', name: 'Helper', icon: 'people-outline', defaultDailyRate: 500 },
  { id: 'painter', name: 'Painter', icon: 'color-palette-outline', defaultDailyRate: 750 },
  { id: 'electrician', name: 'Electrician', icon: 'flash-outline', defaultDailyRate: 800 },
  { id: 'plumber', name: 'Plumber', icon: 'water-outline', defaultDailyRate: 800 },
  { id: 'carpenter', name: 'Carpenter', icon: 'construct-outline', defaultDailyRate: 850 },
  { id: 'tile', name: 'Tile Mason', icon: 'grid-outline', defaultDailyRate: 900 },
  { id: 'welder', name: 'Welder', icon: 'flame-outline', defaultDailyRate: 800 },
  { id: 'supervisor', name: 'Supervisor', icon: 'shield-checkmark-outline', defaultDailyRate: 1000 },
  { id: 'other', name: 'Other', icon: 'create-outline', defaultDailyRate: 700 },
];

export function WorkerFormModal({
  spec,
  data,
  worker,
  busy,
  onClose,
  onSave,
}: WorkerFormModalProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width > 768;
  const isNarrow = width < 380;
  const isEdit = spec.action === 'worker.update' || Boolean(worker);

  const activeWorker = useMemo(() => {
    if (worker) return worker;
    if (spec.entity_id) {
      return data.workers.find((w) => w.id === spec.entity_id);
    }
    return undefined;
  }, [worker, spec.entity_id, data.workers]);

  // Form State
  const [name, setName] = useState<string>(
    String(spec.initial.name || activeWorker?.name || '')
  );
  const [phone, setPhone] = useState<string>(
    String(spec.initial.phone || activeWorker?.phone || '')
  );
  const [photo, setPhoto] = useState<string>(
    String(spec.initial.photo || activeWorker?.photo || '')
  );
  const [uploadingImage, setUploadingImage] = useState<boolean>(false);

  // Skill State
  const initialSkillStr = String(spec.initial.skill || activeWorker?.skill || 'Mason');
  const matchedSkill = COMMON_SKILLS.find(
    (s) =>
      s.name.toLowerCase() === initialSkillStr.toLowerCase() ||
      initialSkillStr.toLowerCase().includes(s.id)
  );

  const [selectedSkillId, setSelectedSkillId] = useState<string>(
    matchedSkill ? matchedSkill.id : 'other'
  );
  const [customSkill, setCustomSkill] = useState<string>(
    matchedSkill ? '' : initialSkillStr
  );
  const [isSkillDropdownOpen, setIsSkillDropdownOpen] = useState(false);

  const selectedSkill = useMemo(() => {
    return COMMON_SKILLS.find((s) => s.id === selectedSkillId) || COMMON_SKILLS[0];
  }, [selectedSkillId]);

  // Daily Wage Rate
  const [dailyRate, setDailyRate] = useState<string>(
    spec.initial.daily_rate
      ? String(spec.initial.daily_rate)
      : activeWorker
        ? String(Number(activeWorker.daily_rate) / 100)
        : ''
  );

  // Overtime Rate per hour
  const [overtimeRate, setOvertimeRate] = useState<string>(() => {
    if (spec.initial.overtime_rate !== undefined && spec.initial.overtime_rate !== '') {
      const n = Number(spec.initial.overtime_rate);
      return n > 0 ? String(n) : '';
    }
    if (activeWorker?.overtime_rate !== undefined) {
      const n = Number(activeWorker.overtime_rate);
      return n > 0 ? String(n / 100) : '';
    }
    return '';
  });

  // Active Status
  const [active, setActive] = useState<boolean>(
    spec.initial.active !== undefined
      ? String(spec.initial.active) === 'true'
      : activeWorker
        ? activeWorker.active
        : true
  );

  // Keyboard awareness for Native & Mobile Web
  const scrollRef = useRef<ScrollView>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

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

  const scrollInputIntoView = (yOffset: number) => {
    setTimeout(() => scrollRef.current?.scrollTo({ y: yOffset, animated: true }), 90);
    setTimeout(() => scrollRef.current?.scrollTo({ y: yOffset, animated: true }), 280);
  };

  const handlePickImage = async () => {
    try {
      setUploadingImage(true);
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        showToast('Please grant permission to access photos', 'e');
        setUploadingImage(false);
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        if (asset.base64) {
          const mime = asset.mimeType || 'image/jpeg';
          setPhoto(`data:${mime};base64,${asset.base64}`);
        } else if (asset.uri) {
          setPhoto(asset.uri);
        }
      }
    } catch {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = (e: any) => {
          const file = e.target?.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = (uploadEvent) => {
            const rawDataUrl = uploadEvent.target?.result as string;
            if (rawDataUrl) {
              const img = new (window as any).Image();
              img.onload = () => {
                const canvas = document.createElement('canvas');
                const maxDim = 320;
                let w = img.width;
                let h = img.height;
                if (w > h) {
                  if (w > maxDim) {
                    h = Math.round((h * maxDim) / w);
                    w = maxDim;
                  }
                } else {
                  if (h > maxDim) {
                    w = Math.round((w * maxDim) / h);
                    h = maxDim;
                  }
                }
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  ctx.drawImage(img, 0, 0, w, h);
                  const outMime =
                    file.type === 'image/png' || file.type === 'image/webp'
                      ? 'image/png'
                      : 'image/jpeg';
                  setPhoto(canvas.toDataURL(outMime, 0.85));
                } else {
                  setPhoto(rawDataUrl);
                }
              };
              img.src = rawDataUrl;
            }
          };
          reader.readAsDataURL(file);
        };
        input.click();
      }
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSelectSkill = (skill: SkillOption) => {
    setSelectedSkillId(skill.id);
    if (skill.id !== 'other') {
      setCustomSkill('');
    }
    if (!isEdit && !dailyRate.trim()) {
      setDailyRate(String(skill.defaultDailyRate));
    }
    setIsSkillDropdownOpen(false);
  };

  const handleSubmit = () => {
    const cleanName = name.trim();
    if (!cleanName) {
      showToast('Please enter worker full name', 'e');
      return;
    }

    const cleanPhone = phone.trim();
    const phoneDigits = cleanPhone.replace(/\D/g, '');
    if (cleanPhone && (cleanPhone.length > 13 || phoneDigits.length < 10 || phoneDigits.length > 13)) {
      showToast('Please enter a valid mobile number (10 to 13 characters)', 'e');
      return;
    }

    const dailyNum = parseFloat(dailyRate);
    if (isNaN(dailyNum) || dailyNum <= 0) {
      showToast('Please enter a valid daily rate', 'e');
      return;
    }

    if (selectedSkillId === 'other' && !customSkill.trim()) {
      showToast('Please enter custom skill / work', 'e');
      return;
    }

    const finalSkill =
      selectedSkillId === 'other' ? customSkill.trim() : selectedSkill.name;

    const otNum = parseFloat(overtimeRate);
    const validOtNum = !isNaN(otNum) && otNum > 0 ? otNum : 0;

    onSave({
      name: cleanName,
      phone: cleanPhone,
      skill: finalSkill,
      daily_rate: String(dailyNum),
      overtime_rate: String(validOtNum),
      active: active ? 'true' : 'false',
      photo: photo.trim(),
    });
  };

  return (
    <View style={styles.pageRoot}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Standard Minimal Header */}
        <TopNavBar
          title={isEdit ? 'Edit Worker' : 'Add Worker'}
          onBack={() => !busy && onClose()}
        />

        <ScrollView
          ref={scrollRef}
          style={styles.scrollArea}
          contentContainerStyle={[
            styles.scrollContent,
            isDesktop && styles.scrollContentDesktop,
            {
              paddingBottom:
                keyboardHeight > 0 ? keyboardHeight + 90 : keyboardVisible ? 300 : 28,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.formCard}>
            {/* Compact Horizontal Photo Header */}
            <View style={styles.profileTopRow}>
              <Pressable
                onPress={handlePickImage}
                disabled={uploadingImage}
                style={({ pressed }) => [styles.avatarTouch, pressed && { opacity: 0.85 }]}
                accessibilityLabel="Upload worker photo"
              >
                {photo ? (
                  <Image source={{ uri: photo }} style={styles.avatarImage} />
                ) : (
                  <View style={styles.avatarPlaceholder}>
                    <AppIcon name="person" size={24} color="#94A3B8" />
                  </View>
                )}
                <View style={styles.cameraBadge}>
                  {uploadingImage ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <AppIcon name="camera" size={11} color="#FFFFFF" />
                  )}
                </View>
              </Pressable>

              <View style={styles.profileMetaCol}>
                <Text style={styles.profileHintTitle}>
                  {photo ? 'Worker Photo Added' : 'Worker Photo (Optional)'}
                </Text>
                <View style={styles.avatarLabelRow}>
                  <Pressable onPress={handlePickImage} disabled={uploadingImage}>
                    <Text style={styles.avatarActionText}>
                      {photo ? 'Change Photo' : 'Upload Photo'}
                    </Text>
                  </Pressable>
                  {photo ? (
                    <>
                      <Text style={styles.avatarDot}>•</Text>
                      <Pressable onPress={() => setPhoto('')}>
                        <Text style={styles.avatarRemoveText}>Remove</Text>
                      </Pressable>
                    </>
                  ) : null}
                </View>
              </View>
            </View>

            {/* Full Name */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                Full Name <Text style={styles.reqStar}>*</Text>
              </Text>
              <View style={styles.inputBox}>
                <AppIcon name="person-outline" size={16} color="#94A3B8" />
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. Ramesh Kumar"
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                  autoCapitalize="words"
                  returnKeyType="next"
                />
              </View>
            </View>

            {/* Mobile Number */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Mobile Number (Optional)</Text>
              <View style={styles.inputBox}>
                <AppIcon name="call-outline" size={16} color="#94A3B8" />
                <TextInput
                  value={phone}
                  onChangeText={(val) => setPhone(val.replace(/[^\d+]/g, '').slice(0, 13))}
                  placeholder="Mobile number (e.g. +919876543210)"
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                  keyboardType="phone-pad"
                  maxLength={13}
                />

              </View>
            </View>

            {/* Skill / Role Dropdown */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                Skill / Role <Text style={styles.reqStar}>*</Text>
              </Text>
              <Pressable
                onPress={() => setIsSkillDropdownOpen((v) => !v)}
                style={styles.inputBox}
                accessibilityRole="button"
              >
                <AppIcon name={selectedSkill.icon} size={16} color="#2563EB" />
                <Text style={styles.dropdownValText} numberOfLines={1}>
                  {selectedSkill.name}
                </Text>
                <AppIcon
                  name={isSkillDropdownOpen ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color="#94A3B8"
                />
              </Pressable>

              {isSkillDropdownOpen && (
                <View style={styles.dropdownList}>
                  <ScrollView
                    style={{ maxHeight: 190 }}
                    nestedScrollEnabled
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator
                  >
                    {COMMON_SKILLS.map((skill, idx) => {
                      const isSelected = selectedSkillId === skill.id;
                      return (
                        <Pressable
                          key={skill.id}
                          onPress={() => handleSelectSkill(skill)}
                          style={[
                            styles.dropdownRow,
                            idx < COMMON_SKILLS.length - 1 && styles.dropdownRowBorder,
                            isSelected && styles.dropdownRowActive,
                          ]}
                        >
                          <AppIcon
                            name={skill.icon}
                            size={15}
                            color={isSelected ? '#2563EB' : '#64748B'}
                          />
                          <Text
                            style={[
                              styles.dropdownRowText,
                              isSelected && styles.dropdownRowTextActive,
                            ]}
                          >
                            {skill.name}
                          </Text>
                          {isSelected && (
                            <AppIcon name="checkmark" size={16} color="#2563EB" />
                          )}
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              {selectedSkillId === 'other' && (
                <View style={[styles.inputBox, { marginTop: 6 }]}>
                  <AppIcon name="create-outline" size={16} color="#94A3B8" />
                  <TextInput
                    value={customSkill}
                    onChangeText={setCustomSkill}
                    placeholder="Enter custom skill (e.g. POP, Flooring)"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                    onFocus={() => scrollInputIntoView(200)}
                  />
                </View>
              )}
            </View>

            {/* Daily Rate & Overtime Rate */}
            <View style={[styles.ratesRow, isNarrow && styles.ratesCol]}>
              <View style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={styles.fieldLabel} numberOfLines={1}>
                  Daily Rate <Text style={styles.reqStar}>*</Text>
                </Text>
                <View style={styles.rateInputBox}>
                  <Text style={styles.rupeePrefix}>₹</Text>
                  <TextInput
                    value={dailyRate}
                    onChangeText={(t) => setDailyRate(t.replace(/[^0-9.]/g, ''))}
                    placeholder="700"
                    placeholderTextColor="#94A3B8"
                    style={[styles.textInput, styles.rateInputText]}
                    keyboardType="decimal-pad"
                    onFocus={() => scrollInputIntoView(280)}
                  />
                  <View style={styles.unitBadge}>
                    <Text style={styles.unitSuffix}>/day</Text>
                  </View>
                </View>
              </View>

              <View style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={styles.fieldLabel} numberOfLines={1}>
                  Overtime Rate
                </Text>
                <View style={styles.rateInputBox}>
                  <Text style={styles.rupeePrefix}>₹</Text>
                  <TextInput
                    value={overtimeRate}
                    onChangeText={(t) => setOvertimeRate(t.replace(/[^0-9.]/g, ''))}
                    placeholder="100"
                    placeholderTextColor="#94A3B8"
                    style={[styles.textInput, styles.rateInputText]}
                    keyboardType="decimal-pad"
                    onFocus={() => scrollInputIntoView(310)}
                  />
                  <View style={styles.unitBadge}>
                    <Text style={styles.unitSuffix}>/hr</Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Worker Status */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Status</Text>
              <View style={styles.statusTrack}>
                <Pressable
                  onPress={() => setActive(true)}
                  style={({ pressed }) => [
                    styles.statusPill,
                    active && styles.statusPillActive,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <AppIcon
                    name={active ? 'checkmark-circle' : 'ellipse-outline'}
                    size={16}
                    color={active ? '#16A34A' : '#94A3B8'}
                  />
                  <Text style={[styles.statusPillText, active && styles.statusPillTextActive]}>
                    Active
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setActive(false)}
                  style={({ pressed }) => [
                    styles.statusPill,
                    !active && styles.statusPillInactive,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <AppIcon
                    name={!active ? 'pause-circle' : 'ellipse-outline'}
                    size={16}
                    color={!active ? '#DC2626' : '#94A3B8'}
                  />
                  <Text style={[styles.statusPillText, !active && styles.statusPillTextInactive]}>
                    Inactive
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>

        {/* STICKY FOOTER (hidden while mobile keyboard is open so bottom fields stay unobstructed) */}
        {(!keyboardVisible || isDesktop) ? (
          <View style={styles.footerBar}>
            <View style={[styles.footerInner, isDesktop && styles.footerInnerDesktop]}>
              <Pressable
                onPress={() => !busy && onClose()}
                style={styles.cancelBtn}
                disabled={busy}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>

              <Pressable
                onPress={handleSubmit}
                style={({ pressed }) => [
                  styles.saveBtn,
                  busy && { opacity: 0.65 },
                  pressed && !busy && { opacity: 0.9 },
                ]}
                disabled={busy}
                accessibilityRole="button"
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {isEdit ? 'Save Changes' : 'Add Worker'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  pageRoot: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 28,
  },
  scrollContentDesktop: {
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
    paddingVertical: 18,
  },
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 15,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 14,
    ...Platform.select({
      web: { boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)' } as any,
      default: { elevation: 1 },
    }),
  },
  profileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  avatarTouch: {
    width: 56,
    height: 56,
    position: 'relative',
  },
  avatarImage: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: '#FFFFFF',
  },
  avatarPlaceholder: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  cameraBadge: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.primary,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileMetaCol: {
    flex: 1,
    gap: 3,
  },
  profileHintTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  avatarLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  avatarActionText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Colors.primary,
  },
  avatarDot: {
    fontSize: 12,
    color: '#CBD5E1',
  },
  avatarRemoveText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.danger,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
  },
  reqStar: {
    color: Colors.danger,
  },
  inputBox: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: '500',
    color: Colors.textPrimary,
    paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  dropdownValText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  dropdownList: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    marginTop: 4,
  },
  dropdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  dropdownRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownRowActive: {
    backgroundColor: '#EFF6FF',
  },
  dropdownRowText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#334155',
  },
  dropdownRowTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  ratesRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  ratesCol: {
    flexDirection: 'column',
    gap: 12,
  },
  rateInputBox: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 10,
  },
  rupeePrefix: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  rateInputText: {
    fontSize: 15,
    fontWeight: '700',
  },
  unitBadge: {
    backgroundColor: '#EEF2F6',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  unitSuffix: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  statusTrack: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 11,
    padding: 4,
    gap: 6,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  statusPill: {
    flex: 1,
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 8,
  },
  statusPillActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  statusPillInactive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  statusPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  statusPillTextActive: {
    color: '#15803D',
    fontWeight: '700',
  },
  statusPillTextInactive: {
    color: '#B91C1C',
    fontWeight: '700',
  },
  footerBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 22 : 12,
  },
  footerInner: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  footerInnerDesktop: {
    maxWidth: 520,
    alignSelf: 'center',
  },
  cancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  saveBtn: {
    flex: 1.4,
    height: 46,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
