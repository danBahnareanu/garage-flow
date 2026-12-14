import { Colors } from '@/constants/colors';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const BUTTON_SIZE = 40;

/**
 * Round header button in the app's own style. Used instead of the native
 * bar buttons so OS restyles (e.g. iOS 26 Liquid Glass) can't change it.
 */
export const HeaderIconButton: React.FC<{
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  accessibilityLabel: string;
}> = ({ icon, onPress, accessibilityLabel }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    hitSlop={8}
    style={({ pressed }) => [styles.button, { opacity: pressed ? 0.7 : 1 }]}
  >
    <Ionicons name={icon} size={24} color={Colors.white} />
  </Pressable>
);

/**
 * Fully custom stack header, rendered in JS rather than by the native
 * navigation bar. Plug in via `screenOptions={{ header: (props) => <AppHeader {...props} /> }}`.
 */
export const AppHeader: React.FC<NativeStackHeaderProps> = ({ navigation, route, options, back }) => {
  const insets = useSafeAreaInsets();
  const title = typeof options.title === 'string' ? options.title : route.name;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <View style={styles.side}>
          {back ? (
            <HeaderIconButton
              icon="chevron-back"
              onPress={navigation.goBack}
              accessibilityLabel="Go back"
            />
          ) : null}
        </View>

        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>

        <View style={[styles.side, styles.sideRight]}>
          {options.headerRight?.({ tintColor: Colors.white, canGoBack: !!back })}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.background,
  },
  bar: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  side: {
    width: BUTTON_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
  },
  sideRight: {
    justifyContent: 'flex-end',
  },
  title: {
    flex: 1,
    textAlign: 'center',
    marginHorizontal: 8,
    color: Colors.white,
    fontSize: 18,
    fontWeight: 'bold',
  },
  button: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
