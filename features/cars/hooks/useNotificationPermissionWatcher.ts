import { useEffect } from 'react';
import { AppState } from 'react-native';
import useCarStore from '../store/carList.store';
import {
  detectPermissionGrantedOutsideApp,
  rescheduleAllNotifications,
} from '../utils/notificationService';

/**
 * Records saved while notifications were off have no reminders scheduled.
 * When the user turns notifications on in the Settings app and returns,
 * schedule reminders for every car so nothing is missed.
 *
 * Grants made through the in-app system prompt are ignored here: the code
 * that asked for permission schedules its own reminders.
 */
export const useNotificationPermissionWatcher = () => {
  useEffect(() => {
    const check = async () => {
      try {
        if (!(await detectPermissionGrantedOutsideApp())) return;
        const { cars, updateInsuranceRecord, updateInspectionRecord, updateVignetteRecord } =
          useCarStore.getState();
        await rescheduleAllNotifications(
          cars,
          updateInsuranceRecord,
          updateInspectionRecord,
          updateVignetteRecord,
        );
      } catch (error) {
        console.error('Notification permission check failed:', error);
      }
    };

    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, []);
};
