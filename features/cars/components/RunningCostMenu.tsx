import { BottomSheetModal } from '@/features/cars/components/BottomSheetModal';
import { MenuItem, menuStyles } from '@/features/cars/components/DropdownMenu';
import React from 'react';

interface RunningCostMenuProps {
  visible: boolean;
  onClose: () => void;
  /** Called once the menu's modal has fully closed (safe to open another modal) */
  onClosed?: () => void;
  onExportXlsx: () => void;
}

export const RunningCostMenu: React.FC<RunningCostMenuProps> = ({
  visible,
  onClose,
  onClosed,
  onExportXlsx,
}) => (
  <BottomSheetModal
    visible={visible}
    onClose={onClose}
    onClosed={onClosed}
    dragArea="full"
    contentStyle={menuStyles.sheetContent}
  >
    <MenuItem icon="grid-outline" label="Export to Excel" onPress={onExportXlsx} />
  </BottomSheetModal>
);
