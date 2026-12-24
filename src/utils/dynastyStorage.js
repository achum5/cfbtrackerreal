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

/** When someone last changed a dynasty, to tell which of two copies is newer. */
export function lastChangedAt(dynasty) {
  const edited = Number(dynasty?.lastModified)
  if (edited) return edited
  const saved = dynasty?.updatedAt
  if (typeof saved?.toMillis === 'function') return saved.toMillis()
  if (saved?.seconds) return saved.seconds * 1000
  return Date.parse(saved) || 0
}

// The cloud dynasty a device one was copied from. Older copies kept its id.
const cloudIdOf = (deviceDynasty) => String(deviceDynasty.copiedFromCloudId || deviceDynasty.id)

/** The copies of one cloud dynasty among the dynasties on this device. */
export const deviceCopiesOf = (cloudId, deviceList) =>
  deviceList.filter(d => cloudIdOf(d) === String(cloudId))

/** A copy nobody has edited since it was made. */
export const isUntouchedCopy = (d) => !!d.copiedFromCloudId && d.copiedFromCloudAt === lastChangedAt(d)

/** An id for a new device dynasty that nothing in the list uses yet. */
export function newDeviceId(deviceList) {
  const used = new Set(deviceList.map(d => String(d.id)))
  let id = Date.now()
  while (used.has(String(id))) id++
  return String(id)
}

/**
 * Device dynasties that share an id with an older cloud dynasty while the cloud
 * one is usable. Both have to be listed, so these need an id of their own.
 */
export function deviceCopiesNeedingOwnId(deviceList, cloudList, { isPremium }) {
  if (!isPremium) return []
  const cloudById = new Map(cloudList.map(d => [String(d.id), d]))
  return deviceList.filter(d => {
    const cloud = cloudById.get(String(d.id))
    return cloud && lastChangedAt(d) > lastChangedAt(cloud)
  })
}

/** Give one device dynasty its own id, and remember the cloud dynasty it came from. */
export const withOwnId = (deviceList, dynasty) => deviceList.map(d => (
  d === dynasty ? { ...d, id: newDeviceId(deviceList), copiedFromCloudId: cloudIdOf(d) } : d
))

/**
 * One list from the dynasties on this device and those in the cloud.
 * Without premium the cloud one is read-only, so an up-to-date device copy
 * stands in for it. With premium the cloud one wins when the ids are the same.
 */
export function mergeDynastyLists(deviceList, cloudList, { isPremium }) {
  if (isPremium) {
    const cloudIds = new Set(cloudList.map(d => String(d.id)))
    return [...deviceList.filter(d => !cloudIds.has(String(d.id))), ...cloudList]
  }
  const deviceIds = new Set(deviceList.map(d => String(d.id)))
  const standsIn = (cloud) => deviceIds.has(String(cloud.id))
    || deviceCopiesOf(cloud.id, deviceList).some(d => lastChangedAt(d) >= lastChangedAt(cloud))
  return [...deviceList, ...cloudList.filter(d => !standsIn(d))]
}
