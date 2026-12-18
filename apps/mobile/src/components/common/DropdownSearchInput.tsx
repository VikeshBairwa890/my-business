import React from 'react';
import { View, TextInput, Pressable, StyleSheet, Platform } from 'react-native';
import { AppIcon } from '../icons/AppIcon';

export interface DropdownSearchInputProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
}

/**
 * Compact search input rendered at the top of anchored dropdown menus.
 */
export function DropdownSearchInput({
  value,
  onChangeText,
  placeholder = 'Search...',
}: DropdownSearchInputProps) {
  return (
    <View style={styles.wrap}>
      <AppIcon name="search" size={15} color="#64748B" />
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#94A3B8"
        autoCorrect={false}
        autoCapitalize="none"
      />
      {value.length > 0 && (
        <Pressable onPress={() => onChangeText('')} hitSlop={8}>
          <AppIcon name="close-circle" size={16} color="#94A3B8" />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  input: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: '#0F172A',
    paddingVertical: 2,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
});
