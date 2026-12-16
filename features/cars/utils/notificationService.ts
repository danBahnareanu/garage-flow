import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Alert, Linking, Platform } from 'react-native';
import useSettingsStore from '../store/settings.store';
import { Car, InspectionRecord, InsuranceRecord, VignetteRecord } from '../types/car.types';

const REMINDER_CHANNEL_ID = 'reminders';

export const REMINDER_OFFSETS = [
  { days: 30, label: 'expires in 30 days', settingLabel: '30 days before' },
  { days: 14, label: 'expires in 2 weeks', settingLabel: '2 weeks before' },
  { days: 7, label: 'expires in 1 week', settingLabel: '1 week before' },
  { days: 0, label: 'expires today!', settingLabel: 'On expiry day' },
];

function getActiveReminderOffsets() {
  const enabled = useSettingsStore.getState().enabledReminderDays;
  return REMINDER_OFFSETS.filter((offset) => enabled.includes(offset.days));
}

export function setupNotificationHandler() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: 'Reminders',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
}

/**
 * Whether reminders can actually be shown. On Android the user can also block
 * just the "Reminders" channel (e.g. long-press a notification → turn off),
 * which leaves the permission granted but silences every reminder.
 */
export async function areNotificationsEnabled(): Promise<boolean> {
  const { granted } = await Notifications.getPermissionsAsync();
  if (!granted) return false;

  if (Platform.OS === 'android') {
    const channel = await Notifications.getNotificationChannelAsync(REMINDER_CHANNEL_ID);
    if (channel && channel.importance === Notifications.AndroidImportance.NONE) return false;
  }
  return true;
}

/** Opens the app's notification settings (Android) or the app's Settings page (iOS). */
export const openNotificationSettings = async () => {
  const androidPackage = Constants.expoConfig?.android?.package;
  if (Platform.OS === 'android' && androidPackage) {
    try {
      await Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [
        { key: 'android.provider.extra.APP_PACKAGE', value: androidPackage },
      ]);
      return;
    } catch {
      // Fall back to the App info screen below
    }
  }
  await Linking.openSettings();
};

/*
 * Permission state as last seen by this module. A grant made through the
 * in-app system prompt is handled by the code that asked for it, so
 * `detectPermissionGrantedOutsideApp` must not treat it as an outside change
 * (otherwise both would schedule reminders and the user gets duplicates).
 * The prompt itself fires AppState 'active' when it closes, on both platforms.
 */
let knownEnabled: boolean | null = null;
let requestInFlight = false;

/**
 * Returns true once when notifications went from off to on outside the app
 * (i.e. in the Settings app), so reminders can be (re)scheduled.
 */
export async function detectPermissionGrantedOutsideApp(): Promise<boolean> {
  if (requestInFlight) return false;
  const enabled = await areNotificationsEnabled();
  // A system prompt may have opened or finished while we were waiting
  if (requestInFlight) return false;

  const wasEnabled = knownEnabled;
  knownEnabled = enabled;
  return wasEnabled === false && enabled;
}

// Shown at most once per app session: requestPermissions runs on every record
// save, and repeating the alert each time would be nagging.
let deniedAlertShown = false;

const showNotificationsDeniedAlert = () => {
  if (deniedAlertShown) return;
  deniedAlertShown = true;
  Alert.alert(
    'Notifications are off',
    'Garage Flow can remind you before insurance, inspections and road tax expire. You can allow notifications in Settings.',
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: openNotificationSettings },
    ],
  );
};

/**
 * Returns whether notifications may be scheduled. Asks the user when the OS
 * still allows it; once they have denied it (the OS never re-prompts), points
 * them to Settings instead of failing silently.
 */
export async function requestPermissions(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) {
    knownEnabled = true;
    return true;
  }

  if (current.canAskAgain) {
    requestInFlight = true;
    try {
      const { granted } = await Notifications.requestPermissionsAsync();
      // Update before clearing the flag (same synchronous step) so the
      // watcher never sees a stale "off" after this grant
      knownEnabled = granted;
      // If they just said no in the system prompt, respect it for now
      return granted;
    } finally {
      requestInFlight = false;
    }
  }

  knownEnabled = false;
  showNotificationsDeniedAlert();
  return false;
}

// --- Generic scheduling core ---

async function scheduleExpiryNotifications(
  carName: string,
  title: string,
  expiryDateISO: string,
  recordId: string,
  dataType: string,
): Promise<string[]> {
  const expiry = new Date(expiryDateISO);
  const now = new Date();
  const ids: string[] = [];

  for (const offset of getActiveReminderOffsets()) {
    const triggerDate = new Date(expiry);
    triggerDate.setDate(triggerDate.getDate() - offset.days);
    triggerDate.setHours(9, 0, 0, 0);

    if (triggerDate <= now) continue;

    const trigger: Notifications.DateTriggerInput = {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerDate,
    };
    if (Platform.OS === 'android') {
      trigger.channelId = REMINDER_CHANNEL_ID;
    }

    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body: `${title.replace(' Reminder', '')} for ${carName} ${offset.label}`,
        data: { recordId, type: dataType },
      },
      trigger,
    });
    ids.push(id);
  }

  return ids;
}

export async function cancelScheduledNotifications(notificationIds: string[]): Promise<void> {
  for (const id of notificationIds) {
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
    } catch {
      // Notification may already have fired or been cleared
    }
  }
}

// --- Insurance ---

export async function scheduleInsuranceNotifications(
  carName: string,
  record: InsuranceRecord,
): Promise<string[]> {
  return scheduleExpiryNotifications(
    carName, 'Insurance Reminder', record.expiryDate, record.id, 'insurance-expiry',
  );
}

// --- Inspection ---

export async function scheduleInspectionNotifications(
  carName: string,
  record: InspectionRecord,
): Promise<string[]> {
  if (!record.expiryDate) return [];
  return scheduleExpiryNotifications(
    carName, 'Inspection Reminder', record.expiryDate, record.id, 'inspection-expiry',
  );
}

// --- Vignette ---

export async function scheduleVignetteNotifications(
  carName: string,
  record: VignetteRecord,
): Promise<string[]> {
  return scheduleExpiryNotifications(
    carName, 'Road Tax Reminder', record.expiryDate, record.id, 'vignette-expiry',
  );
}

// --- Recheck on app launch ---

async function recheckRecords<T extends { id: string; expiryDate?: string; notificationIds?: string[] }>(
  records: T[] | undefined,
  carId: string,
  carName: string,
  scheduledIds: Set<string>,
  scheduleFn: (carName: string, record: T) => Promise<string[]>,
  updateFn: (carId: string, recordId: string, updates: Partial<T>) => void,
) {
  if (!records) return;

  for (const record of records) {
    if (!record.notificationIds || record.notificationIds.length === 0) continue;

    const allIntact = record.notificationIds.every((id) => scheduledIds.has(id));
    if (allIntact) continue;

    // If no expiry date or all triggers are in the past, clear IDs
    if (!record.expiryDate) {
      updateFn(carId, record.id, { notificationIds: [] } as unknown as Partial<T>);
      continue;
    }

    const expiry = new Date(record.expiryDate);
    const now = new Date();
    const expiryTrigger = new Date(expiry);
    expiryTrigger.setHours(9, 0, 0, 0);
    if (expiryTrigger <= now) {
      updateFn(carId, record.id, { notificationIds: [] } as unknown as Partial<T>);
      continue;
    }

    // Cancel remaining and reschedule
    await cancelScheduledNotifications(record.notificationIds);
    const newIds = await scheduleFn(carName, record);
    updateFn(carId, record.id, { notificationIds: newIds } as unknown as Partial<T>);
  }
}

export async function recheckAllNotifications(
  cars: Car[],
  updateInsuranceRecord: (carId: string, recordId: string, updates: Partial<InsuranceRecord>) => void,
  updateInspectionRecord: (carId: string, recordId: string, updates: Partial<InspectionRecord>) => void,
  updateVignetteRecord: (carId: string, recordId: string, updates: Partial<VignetteRecord>) => void,
): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const scheduledIds = new Set(scheduled.map((n) => n.identifier));

  for (const car of cars) {
    const carName = `${car.make} ${car.model}`;
    await recheckRecords(car.insuranceHistory, car.id, carName, scheduledIds, scheduleInsuranceNotifications, updateInsuranceRecord);
    await recheckRecords(car.inspectionHistory, car.id, carName, scheduledIds, scheduleInspectionNotifications, updateInspectionRecord);
    await recheckRecords(car.vignetteHistory, car.id, carName, scheduledIds, scheduleVignetteNotifications, updateVignetteRecord);
  }
}

// --- Reschedule after reminder settings change ---

async function rescheduleRecords<T extends { id: string; expiryDate?: string; notificationIds?: string[] }>(
  records: T[] | undefined,
  carId: string,
  carName: string,
  scheduleFn: (carName: string, record: T) => Promise<string[]>,
  updateFn: (carId: string, recordId: string, updates: Partial<T>) => void,
) {
  if (!records) return;
  const now = new Date();

  for (const record of records) {
    const hasExistingIds = !!record.notificationIds && record.notificationIds.length > 0;

    let expiryInFuture = false;
    if (record.expiryDate) {
      const expiryTrigger = new Date(record.expiryDate);
      expiryTrigger.setHours(9, 0, 0, 0);
      expiryInFuture = expiryTrigger > now;
    }

    if (!hasExistingIds && !expiryInFuture) continue;

    if (hasExistingIds) {
      await cancelScheduledNotifications(record.notificationIds!);
    }
    const newIds = expiryInFuture ? await scheduleFn(carName, record) : [];
    updateFn(carId, record.id, { notificationIds: newIds } as unknown as Partial<T>);
  }
}

export async function rescheduleAllNotifications(
  cars: Car[],
  updateInsuranceRecord: (carId: string, recordId: string, updates: Partial<InsuranceRecord>) => void,
  updateInspectionRecord: (carId: string, recordId: string, updates: Partial<InspectionRecord>) => void,
  updateVignetteRecord: (carId: string, recordId: string, updates: Partial<VignetteRecord>) => void,
): Promise<void> {
  for (const car of cars) {
    const carName = `${car.make} ${car.model}`;
    await rescheduleRecords(car.insuranceHistory, car.id, carName, scheduleInsuranceNotifications, updateInsuranceRecord);
    await rescheduleRecords(car.inspectionHistory, car.id, carName, scheduleInspectionNotifications, updateInspectionRecord);
    await rescheduleRecords(car.vignetteHistory, car.id, carName, scheduleVignetteNotifications, updateVignetteRecord);
  }
}

// --- Test notification ---

export const triggerTestNotification = () => {
  setupNotificationHandler();
  requestPermissions();

  Notifications.scheduleNotificationAsync({
    content: {
      title: 'Look at that notification',
      body: "I'm so proud of myself!",
    },
    trigger: null,
  });
};
