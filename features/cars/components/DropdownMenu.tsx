import { HeaderIconButton } from '@/components/AppHeader';
import { Colors } from '@/constants/colors';
import { BottomSheetModal } from '@/features/cars/components/BottomSheetModal';
import { Car } from '@/features/cars/types/car.types';
import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useEffect, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';

interface DropdownMenuProps {
  visible: boolean;
  onClose: () => void;
  /** Called once the menu's modal has fully closed (safe to open another modal) */
  onClosed?: () => void;
  onAddNewCar: () => void;
  onExportCarList: () => void;
  onImportCarList: () => void;
  onNotificationSettings: () => void;
  cars: Car[];
  onDeleteCar: (car: Car) => void;
}

interface MenuItemProps {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/** A row in a bottom-sheet menu. */
export const MenuItem: React.FC<MenuItemProps> = ({ icon, label, onPress, danger, disabled }) => {
  const color = danger ? Colors.danger : Colors.textPrimary;
  return (
    <TouchableOpacity
      style={[styles.menuItem, disabled && styles.menuItemDisabled]}
      onPress={onPress}
      disabled={disabled}
    >
      <Ionicons name={icon} size={24} color={color} />
      <Text style={[styles.menuItemText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
};

export const DropdownMenu: React.FC<DropdownMenuProps> = ({
  visible,
  onClose,
  onClosed,
  onAddNewCar,
  onExportCarList,
  onImportCarList,
  onNotificationSettings,
  cars,
  onDeleteCar,
}) => {
  const [showDeleteList, setShowDeleteList] = useState(false);

  useEffect(() => {
    if (!visible) {
      setShowDeleteList(false);
    }
  }, [visible]);

  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      onClosed={onClosed}
      dragArea={showDeleteList ? 'handle' : 'full'}
      contentStyle={menuStyles.sheetContent}
    >
      {showDeleteList ? (
        <>
          <MenuItem icon="arrow-back" label="Back" onPress={() => setShowDeleteList(false)} />

          <Text style={styles.deleteListHeader}>Select car to delete</Text>

          <ScrollView style={styles.deleteList}>
            {cars.map((car) => (
              <TouchableOpacity
                key={car.id}
                style={styles.deleteCarItem}
                onPress={() => onDeleteCar(car)}
              >
                <Ionicons name="trash-outline" size={20} color={Colors.danger} />
                <View style={styles.deleteCarInfo}>
                  <Text style={styles.deleteCarText} numberOfLines={1}>
                    {car.name || `${car.make} ${car.model}`}
                  </Text>
                  {car.name ? (
                    <Text style={styles.deleteCarSubtext} numberOfLines={1}>
                      {car.make} {car.model}
                    </Text>
                  ) : null}
                </View>
                {car.licensePlate ? (
                  <View style={styles.plateBox}>
                    <Text style={styles.plateText}>{car.licensePlate.toUpperCase()}</Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </>
      ) : (
        <>
          <MenuItem icon="add-circle-outline" label="Add New Car" onPress={onAddNewCar} />
          <MenuItem icon="trash-outline" label="Delete Car" onPress={() => setShowDeleteList(true)} danger />
          <MenuItem icon="share-outline" label="Export Car List" onPress={onExportCarList} />
          <MenuItem icon="download-outline" label="Import Car List" onPress={onImportCarList} />
          <MenuItem icon="notifications-outline" label="Notification Settings" onPress={onNotificationSettings} />
        </>
      )}
    </BottomSheetModal>
  );
};

export const MenuButton: React.FC<{ onPress: () => void }> = ({ onPress }) => (
  <HeaderIconButton icon="ellipsis-horizontal" onPress={onPress} accessibilityLabel="Open menu" />
);

export const menuStyles = StyleSheet.create({
  sheetContent: {
    paddingBottom: 40,
    minHeight: '30%',
  },
});

const styles = StyleSheet.create({
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    marginHorizontal: 16,
    marginVertical: 4,
    borderRadius: 12,
    backgroundColor: Colors.background,
  },
  menuItemDisabled: {
    opacity: 0.5,
  },
  menuItemText: {
    color: Colors.textPrimary,
    fontSize: 18,
    marginLeft: 16,
    fontWeight: '500',
  },
  deleteListHeader: {
    color: Colors.textMuted,
    fontSize: 14,
    marginHorizontal: 20,
    marginTop: 8,
    marginBottom: 8,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  deleteList: {
    maxHeight: 300,
  },
  deleteCarItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    marginHorizontal: 16,
    marginVertical: 4,
    borderRadius: 12,
    backgroundColor: Colors.background,
  },
  deleteCarInfo: {
    flex: 1,
    marginLeft: 12,
    marginRight: 8,
  },
  deleteCarText: {
    color: Colors.textPrimary,
    fontSize: 16,
    fontWeight: '500',
  },
  deleteCarSubtext: {
    color: Colors.purpleMuted,
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  plateBox: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    backgroundColor: Colors.plateBackground,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#000',
  },
  plateText: {
    color: Colors.plateText,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
  },
});
