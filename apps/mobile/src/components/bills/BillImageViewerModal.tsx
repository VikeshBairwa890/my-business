import React from 'react';
import {
  Modal,
  View,
  Text,
  Image,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppIcon } from '../icons/AppIcon';
import { triggerBrowserDownload } from '../../storage/docStorage';

export interface BillImageViewerModalProps {
  visible: boolean;
  imageUrl: string;
  title?: string;
  date?: string;
  amount?: number | string;
  party?: string;
  onClose: () => void;
}

export function BillImageViewerModal({
  visible,
  imageUrl,
  title = 'Bill / Parchi Photo',
  date,
  amount,
  party,
  onClose,
}: BillImageViewerModalProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width > 768;

  if (!visible || !imageUrl) return null;

  const isPdf =
    title.toLowerCase().endsWith('.pdf') ||
    imageUrl.toLowerCase().includes('.pdf') ||
    imageUrl.startsWith('data:application/pdf') ||
    imageUrl.includes('application/pdf');

  const handleDownload = () => {
    if (Platform.OS === 'web') {
      const ext = isPdf ? 'pdf' : 'jpg';
      const cleanName = title.toLowerCase().endsWith(`.${ext}`) ? title : `${title}.${ext}`;
      triggerBrowserDownload(imageUrl, cleanName);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <SafeAreaView style={[styles.container, isDesktop && styles.containerDesktop]}>
          {/* Header Bar */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={[styles.iconCircle, isPdf && { backgroundColor: '#FEF2F2' }]}>
                <AppIcon name={isPdf ? 'document-text' : 'image'} size={14} color={isPdf ? '#DC2626' : '#334155'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle} numberOfLines={1}>
                  {isPdf ? 'Attached Document' : 'Bill Photo'}
                </Text>
              </View>
            </View>

            <View style={styles.headerActions}>
              {Platform.OS === 'web' ? (
                <Pressable
                  onPress={handleDownload}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    pressed && { opacity: 0.7 },
                  ]}
                  accessibilityLabel={isPdf ? 'Download PDF' : 'Download Photo'}
                  hitSlop={6}
                >
                  <AppIcon name="download-outline" size={15} color="#334155" />
                </Pressable>
              ) : null}

              <Pressable
                onPress={onClose}
                style={({ pressed }) => [
                  styles.closeBtn,
                  pressed && { opacity: 0.7, transform: [{ scale: 0.95 }] },
                ]}
                accessibilityLabel="Close viewer"
                hitSlop={6}
              >
                <AppIcon name="close" size={15} color="#DC2626" />
              </Pressable>
            </View>
          </View>

          {/* Document / Image Container */}
          <View style={styles.imageWrapper}>
            {Platform.OS === 'web' && isPdf ? (
              React.createElement('iframe', {
                src: imageUrl,
                title,
                style: {
                  width: '100%',
                  height: '100%',
                  minHeight: 380,
                  border: 'none',
                  backgroundColor: '#FFFFFF',
                  borderRadius: 8,
                },
              })
            ) : Platform.OS === 'web' ? (
              React.createElement('img', {
                src: imageUrl,
                alt: title,
                style: {
                  maxWidth: '100%',
                  maxHeight: '100%',
                  width: 'auto',
                  height: 'auto',
                  objectFit: 'contain',
                  display: 'block',
                  borderRadius: 6,
                },
              })
            ) : (
              <Image
                source={{ uri: imageUrl }}
                style={styles.image}
                resizeMode="contain"
              />
            )}
          </View>

          {/* Footer Note */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              ThekaBook Digital Bill & Expense Verification Record
            </Text>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#FFFFFF',
  },
  containerDesktop: {
    width: '92%',
    maxWidth: 900,
    height: '90%',
    maxHeight: '90%',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 8,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', cursor: 'pointer' } as any) : {}),
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', cursor: 'pointer' } as any) : {}),
  },
  imageWrapper: {
    flex: 1,
    width: '100%',
    height: '100%',
    minHeight: 320,
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  footer: {
    paddingVertical: 7,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  footerText: {
    fontSize: 10,
    color: '#64748B',
    fontStyle: 'italic',
  },
});
