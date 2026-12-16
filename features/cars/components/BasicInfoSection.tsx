import { Colors } from '@/constants/colors';
import { styles } from '@/features/cars/styles/editCarDetail.styles';
import { Car } from '@/features/cars/types/car.types';
import { persistToDocuments, resolveLocalUri } from '@/features/cars/utils/mediaStorage';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Alert, Image, Linking, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import ImageCropPicker from 'react-native-image-crop-picker';

const IMAGE_ASPECT = 16 / 9;

/**
 * Android's Color.parseColor (used by the cropper) only accepts #RRGGBB or
 * #AARRGGBB and throws "Unknown color" on shorthand like '#fff', which makes
 * the cropper fail to open. Expand shorthand / CSS-order alpha accordingly.
 */
const toAndroidHex = (color: string): string => {
  const hex = color.trim();
  if (/^#[0-9a-f]{3}$/i.test(hex)) {
    return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  }
  if (/^#[0-9a-f]{4}$/i.test(hex)) {
    const [r, g, b, a] = hex.slice(1).split('').map((c) => c + c);
    return `#${a}${r}${g}${b}`;
  }
  if (/^#[0-9a-f]{8}$/i.test(hex)) {
    // CSS order is #RRGGBBAA; Android expects #AARRGGBB
    return `#${hex.slice(7, 9)}${hex.slice(1, 7)}`;
  }
  return hex;
};

const cropperOptions = {
  mediaType: 'photo' as const,
  width: 1600,
  height: 900,
  compressImageQuality: 0.8,
  cropperToolbarTitle: 'Crop Image',
  // Android cropper theming (ignored on iOS)
  cropperToolbarColor: toAndroidHex(Colors.background),
  cropperToolbarWidgetColor: toAndroidHex(Colors.white),
  cropperStatusBarColor: toAndroidHex(Colors.background),
  cropperActiveWidgetColor: toAndroidHex(Colors.primary),
};

const isPickerCancelled = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'E_PICKER_CANCELLED';

const PERMISSION_ERROR_CODES = ['E_NO_LIBRARY_PERMISSION', 'E_NO_CAMERA_PERMISSION'];

const isPermissionDenied = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  PERMISSION_ERROR_CODES.includes((error as { code?: string }).code ?? '');

// iOS never re-prompts after a denial, so the only way back is the Settings app.
const showPhotoPermissionAlert = () => {
  Alert.alert(
    'Photo access needed',
    'Garage Flow needs access to your photos to add a picture of your car. You can allow access in Settings.',
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => Linking.openSettings() },
    ],
  );
};

interface BasicInfoSectionProps {
  car: Car;
  onSave: (updates: Partial<Car>) => void;
}

export const BasicInfoSection: React.FC<BasicInfoSectionProps> = ({ car, onSave }) => {
  const [name, setName] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [licensePlate, setLicensePlate] = useState('');
  const [fuel, setFuel] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [currentMileage, setCurrentMileage] = useState('');
  const [vin, setVin] = useState('');
  const [color, setColor] = useState('');
  const [transmission, setTransmission] = useState<'manual' | 'automatic' | ''>('');
  const [notes, setNotes] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [sold, setSold] = useState(false);

  useEffect(() => {
    setName(car.name || '');
    setMake(car.make || '');
    setModel(car.model || '');
    setYear(car.year?.toString() || '');
    setLicensePlate(car.licensePlate || '');
    setFuel(car.fuel || '');
    setPurchasePrice(car.purchasePrice?.toString() || '');
    setCurrentMileage(car.currentMileage?.toString() || '');
    setVin(car.vin || '');
    setColor(car.color || '');
    setTransmission(car.transmission || '');
    setNotes(car.notes || '');
    // A stored image may no longer exist (e.g. imported from another phone or
    // purged from cache). Treat it as "no image" so the picker opens normally.
    setImageUrl(resolveLocalUri(car.imageUrl) || '');
    setSold(car.sold ?? false);
  }, [car]);

  const pickImage = async () => {
    try {
      const image = await ImageCropPicker.openPicker({ ...cropperOptions, cropping: true });
      // The cropper writes to a temp folder the OS may clear; keep our own copy.
      setImageUrl(persistToDocuments(image.path, 'car-image'));
    } catch (error) {
      if (isPickerCancelled(error)) return;
      if (isPermissionDenied(error)) {
        showPhotoPermissionAlert();
        return;
      }
      console.error('Image pick error:', error);
      Alert.alert('Error', 'Could not load the selected image. Please try again.');
    }
  };

  const adjustCrop = async () => {
    const currentUri = resolveLocalUri(imageUrl);
    if (!currentUri) {
      // The original file is gone; let the user pick a new image instead.
      setImageUrl('');
      await pickImage();
      return;
    }
    try {
      const image = await ImageCropPicker.openCropper({ ...cropperOptions, path: currentUri });
      setImageUrl(persistToDocuments(image.path, 'car-image'));
    } catch (error) {
      if (isPickerCancelled(error)) return;
      if (isPermissionDenied(error)) {
        showPhotoPermissionAlert();
        return;
      }
      console.error('Image crop error:', error);
      Alert.alert('Error', 'Could not crop the image. Try selecting it again.');
    }
  };

  const handleSave = () => {
    const parsedYear = parseInt(year, 10);
    if (!make.trim() || !model.trim() || !licensePlate.trim() || isNaN(parsedYear)) {
      Alert.alert('Error', 'Please fill required fields');
      return;
    }
    onSave({
      name: name || undefined,
      make: make || undefined,
      model: model || undefined,
      year: parsedYear,
      licensePlate: licensePlate || undefined,
      fuel: fuel as 'petrol' | 'diesel' | 'electric' | 'hybrid' || undefined,
      purchasePrice: purchasePrice ? parseFloat(purchasePrice) : undefined,
      currentMileage: currentMileage ? parseInt(currentMileage, 10) : undefined,
      vin: vin || undefined,
      color: color || undefined,
      transmission: transmission || undefined,
      notes: notes || undefined,
      imageUrl: imageUrl || undefined,
      sold: sold || undefined,
    });
    Alert.alert('Success', 'Basic info updated!');
  };

  return (
    <View style={styles.basicInfoSection}>
      <View style={styles.sectionHeader}>
        <Ionicons name="car" size={24} color={Colors.primary} />
        <Text style={styles.sectionTitle}>Basic Info</Text>
      </View>

      <Text style={styles.label}>Name</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder="e.g. My Daily Driver"
        placeholderTextColor={Colors.textMuted}
      />

      <View style={styles.basicInfoGrid}>
        <View style={styles.gridItem}>
          <Text style={styles.label}>Make *</Text>
          <TextInput
            style={styles.input}
            value={make}
            onChangeText={setMake}
            placeholder="Toyota"
            placeholderTextColor={Colors.textMuted}
          />
        </View>
        <View style={styles.gridItem}>
          <Text style={styles.label}>Model *</Text>
          <TextInput
            style={styles.input}
            value={model}
            onChangeText={setModel}
            placeholder="Camry"
            placeholderTextColor={Colors.textMuted}
          />
        </View>
      </View>

      <View style={styles.basicInfoGrid}>
        <View style={styles.gridItem}>
          <Text style={styles.label}>Year *</Text>
          <TextInput
            style={styles.input}
            value={year}
            onChangeText={setYear}
            placeholder="2020"
            placeholderTextColor={Colors.textMuted}
            keyboardType="number-pad"
          />
        </View>
        <View style={styles.gridItem}>
          <Text style={styles.label}>Fuel Type</Text>
          <TextInput
            style={styles.input}
            value={fuel}
            onChangeText={setFuel}
            placeholder="Petrol"
            placeholderTextColor={Colors.textMuted}
          />
        </View>
      </View>

      <View style={styles.basicInfoGrid}>
        <View style={styles.gridItem}>
          <Text style={styles.label}>License Plate *</Text>
          <TextInput
            style={styles.input}
            value={licensePlate}
            onChangeText={setLicensePlate}
            placeholder="ABC123"
            placeholderTextColor={Colors.textMuted}
          />
        </View>
      </View>

      <View style={styles.basicInfoGrid}>
        <View style={styles.gridItem}>
          <Text style={styles.label}>Purchase Price (€)</Text>
          <TextInput
            style={styles.input}
            value={purchasePrice}
            onChangeText={setPurchasePrice}
            placeholder="15000"
            placeholderTextColor={Colors.textMuted}
            keyboardType="decimal-pad"
          />
        </View>
        <View style={styles.gridItem}>
          <Text style={styles.label}>Mileage (km)</Text>
          <TextInput
            style={styles.input}
            value={currentMileage}
            onChangeText={setCurrentMileage}
            placeholder="125000"
            placeholderTextColor={Colors.textMuted}
            keyboardType="number-pad"
          />
        </View>
      </View>

      <View style={styles.basicInfoGrid}>
        <View style={styles.gridItem}>
          <Text style={styles.label}>VIN</Text>
          <TextInput
            style={styles.input}
            value={vin}
            onChangeText={setVin}
            placeholder="VIN"
            placeholderTextColor={Colors.textMuted}
            autoCapitalize="characters"
          />
        </View>
        <View style={styles.gridItem}>
          <Text style={styles.label}>Color</Text>
          <TextInput
            style={styles.input}
            value={color}
            onChangeText={setColor}
            placeholder="Silver"
            placeholderTextColor={Colors.textMuted}
          />
        </View>
      </View>

      <Text style={styles.label}>Transmission</Text>
      <View style={styles.buttonRow}>
        <TouchableOpacity
          style={[styles.optionButton, transmission === 'manual' && styles.optionButtonActive]}
          onPress={() => setTransmission('manual')}
        >
          <Text
            style={[styles.optionButtonText, transmission === 'manual' && styles.optionButtonTextActive]}
          >
            Manual
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.optionButton, transmission === 'automatic' && styles.optionButtonActive]}
          onPress={() => setTransmission('automatic')}
        >
          <Text
            style={[
              styles.optionButtonText,
              transmission === 'automatic' && styles.optionButtonTextActive,
            ]}
          >
            Automatic
          </Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.label}>Car Image</Text>
      <TouchableOpacity
        onPress={pickImage}
        style={{
          backgroundColor: Colors.background,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: Colors.border,
          overflow: 'hidden',
          width: '100%',
          aspectRatio: IMAGE_ASPECT,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        {imageUrl ? (
          <Image
            source={{ uri: imageUrl }}
            style={{ width: '100%', height: '100%' }}
            resizeMode="cover"
          />
        ) : (
          <View style={{ alignItems: 'center', gap: 8 }}>
            <Ionicons name="image-outline" size={40} color={Colors.textMuted} />
            <Text style={{ color: Colors.textMuted, fontSize: 14 }}>Tap to select image</Text>
          </View>
        )}
      </TouchableOpacity>
      {imageUrl && (
        <View style={{ marginTop: 8, flexDirection: 'row', justifyContent: 'flex-end', gap: 16 }}>
          <TouchableOpacity onPress={adjustCrop}>
            <Text style={{ color: Colors.primaryLight, fontSize: 12 }}>Adjust crop</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setImageUrl('')}>
            <Text style={{ color: Colors.danger, fontSize: 12 }}>Remove image</Text>
          </TouchableOpacity>
        </View>
      )}

      <Text style={styles.label}>Notes</Text>
      <TextInput
        style={[styles.input, styles.textArea]}
        value={notes}
        onChangeText={setNotes}
        placeholder="Notes..."
        placeholderTextColor={Colors.textMuted}
        multiline
        numberOfLines={2}
        textAlignVertical="top"
      />

      <View style={styles.soldToggle}>
        <Text style={styles.label}>Sold</Text>
        <Switch
          value={sold}
          onValueChange={setSold}
          trackColor={{ false: Colors.border, true: Colors.primary }}
          thumbColor={sold ? Colors.textPrimary : Colors.textMuted}
        />
      </View>

      <TouchableOpacity style={styles.saveBasicButton} onPress={handleSave}>
        <Ionicons name="save" size={16} color={Colors.white} />
        <Text style={styles.saveBasicButtonText}>Save Basic Info</Text>
      </TouchableOpacity>
    </View>
  );
};