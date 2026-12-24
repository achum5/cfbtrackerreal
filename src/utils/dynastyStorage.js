// Firestore ids are 20 letters and digits; ids made on this device are a timestamp.
const looksLikeCloudId = (id) => typeof id === 'string' && id.length >= 20 && !/^\d+$/.test(id)

/**
 * Whether a dynasty is saved in the cloud rather than on this device.
 * The stored storageType decides. A device copy of a cloud dynasty can keep its
 * cloud id, so the id only counts for a record that has no storageType.
 */
export function isStoredInCloud(dynasty, dynastyId = dynasty?.id) {
  if (dynasty?.storageType) return dynasty.storageType === 'cloud'
  return looksLikeCloudId(dynastyId)
}
