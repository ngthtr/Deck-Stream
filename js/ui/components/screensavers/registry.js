// registry.js — Danh sách các bộ sưu tập (list) màn hình chờ cho tab cuối cùng.
// Muốn thêm bộ sưu tập mới: tạo file *-list.js rồi thêm vào mảng COLLECTIONS bên dưới.

import { VEHICLE_COLLECTION } from './vehicle-list.js';
import { TRAIN_COLLECTION } from './train-list.js';
import { MECHANICAL_COLLECTION } from './mechanical-list.js';
import { AQUARIUM_COLLECTION } from './aquarium-list.js';

export const COLLECTIONS = [
  VEHICLE_COLLECTION,
  TRAIN_COLLECTION,
  MECHANICAL_COLLECTION,
  AQUARIUM_COLLECTION,
];

/** Danh sách phẳng mọi màn hình chờ (kèm tên bộ sưu tập) để chuyển nhanh trước/sau. */
export const ALL_SCREENSAVERS = [];
COLLECTIONS.forEach((col) => {
  col.items.forEach((item) => {
    ALL_SCREENSAVERS.push({
      id: item.id,
      name: item.name,
      collectionId: col.id,
      collectionName: col.name,
      ambience: !!item.ambience,
      mount: item.mount,
    });
  });
});

export function findScreensaver(id) {
  for (let i = 0; i < ALL_SCREENSAVERS.length; i++) {
    if (ALL_SCREENSAVERS[i].id === id) return ALL_SCREENSAVERS[i];
  }
  return ALL_SCREENSAVERS[0];
}
