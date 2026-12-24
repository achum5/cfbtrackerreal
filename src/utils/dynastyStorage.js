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

/** Whether the device already holds this version of a cloud dynasty, or a newer one. */
export const hasDeviceCopy = (deviceList, cloud) => deviceList.some(d =>
  cloudIdOf(d) === String(cloud.id) && lastChangedAt(d) >= lastChangedAt(cloud))

// An id that nothing in the list uses yet.
function newDeviceId(deviceList) {
  const used = new Set(deviceList.map(d => String(d.id)))
  let id = Date.now()
  while (used.has(String(id))) id++
  return String(id)
}

const withOwnId = (deviceList, dynasty) => deviceList.map(d => (
  d === dynasty ? { ...d, id: newDeviceId(deviceList), copiedFromCloudId: cloudIdOf(d) } : d
))

/**
 * Add a cloud dynasty to the device list. A copy (cloudStays) gets its own id,
 * so it can be listed next to the cloud one. A dynasty already on the device is
 * only replaced when that loses nothing: it is the same version, or an earlier
 * copy that nobody has edited.
 */
export function addFromCloud(deviceList, dynasty, { cloudStays }) {
  if (cloudStays) {
    const untouched = deviceList.find(d =>
      d.copiedFromCloudId === dynasty.id && d.copiedFromCloudAt === lastChangedAt(d))
    const copy = {
      ...dynasty,
      id: untouched?.id || newDeviceId(deviceList),
      copiedFromCloudId: dynasty.id,
      copiedFromCloudAt: lastChangedAt(dynasty),
    }
    return untouched ? deviceList.map(d => (d === untouched ? copy : d)) : [...deviceList, copy]
  }
  const sameId = deviceList.find(d => String(d.id) === String(dynasty.id))
  if (!sameId) return [...deviceList, dynasty]
  if (lastChangedAt(sameId) === lastChangedAt(dynasty)) return deviceList.map(d => (d === sameId ? dynasty : d))
  return [...withOwnId(deviceList, sameId), dynasty]
}

/**
 * Give an id of its own to each device dynasty that shares one with an older
 * cloud dynasty the user can also use, so that both can be listed.
 */
export function separateFromCloud(deviceList, cloudList, { isPremium }) {
  if (!isPremium) return deviceList
  const cloudById = new Map(cloudList.map(d => [String(d.id), d]))
  return deviceList
    .filter(d => cloudById.has(String(d.id)) && lastChangedAt(d) > lastChangedAt(cloudById.get(String(d.id))))
    .reduce(withOwnId, deviceList)
}

/**
 * One list from the dynasties on this device and those in the cloud.
 * With premium the cloud one wins when both have the same id. Without it the
 * cloud one is read-only, so an up-to-date copy on the device stands in for it.
 */
export function mergeDynastyLists(deviceList, cloudList, { isPremium }) {
  const ids = (list) => new Set(list.map(d => String(d.id)))
  if (isPremium) {
    const cloudIds = ids(cloudList)
    return [...deviceList.filter(d => !cloudIds.has(String(d.id))), ...cloudList]
  }
  const deviceIds = ids(deviceList)
  return [...deviceList, ...cloudList.filter(d => !deviceIds.has(String(d.id)) && !hasDeviceCopy(deviceList, d))]
}
