import React from 'react';
import { View, Platform, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export interface WorkerDefaultAvatarProps {
  size?: number;
}

export function WorkerDefaultAvatar({ size = 36 }: WorkerDefaultAvatarProps) {
  if (Platform.OS === 'web') {
    return (
      <View
        style={[
          styles.wrap,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
          },
        ]}
      >
        {React.createElement(
          'svg',
          {
            width: size,
            height: size,
            viewBox: '0 0 100 100',
            style: { display: 'block', borderRadius: '50%' },
          },
          React.createElement('circle', { cx: '50', cy: '50', r: '50', fill: '#F3F4F6' }),
          React.createElement('path', {
            d: 'M50 56c-14 0-27 7-33 19a49.8 49.8 0 0 0 66 0c-6-12-19-19-33-19z',
            fill: '#9CA3AF',
          }),
          React.createElement('path', {
            d: 'M41 50h18v12c0 4-4 7-9 7s-9-3-9-7V50z',
            fill: '#D1D5DB',
          }),
          React.createElement('path', {
            d: 'M35 33c0-11 7-18 15-18s15 7 15 18v7c0 9-6 16-15 16s-15-7-15-16v-7z',
            fill: '#D1D5DB',
          }),
          React.createElement('path', {
            d: 'M34 35c-1-10 5-21 17-21 10 0 16 7 15 18-1 4-2 6-3 7 0-7-2-12-6-14-4-2-9-1-14 1-4 2-6 5-7 11-1-1-2-1-2-2z',
            fill: '#9CA3AF',
          })
        )}
      </View>
    );
  }

  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
        },
      ]}
    >
      <Ionicons name="person" size={Math.round(size * 0.56)} color="#9CA3AF" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
