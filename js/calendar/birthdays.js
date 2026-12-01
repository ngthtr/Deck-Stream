// birthdays.js — danh sách sinh nhật, lưu trên điện thoại (localStorage). Không đi qua PC.
//   { id, name, day, month, lunar }   lunar = true: ngày/tháng âm lịch

import { CONFIG } from '../config.js';
import { storage } from '../ui/dom.js';

const listeners = [];
let list = load();

function load() {
  const raw = storage.get(CONFIG.storageKeys.birthdays, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b) => b && b.name && b.day >= 1 && b.day <= 31 && b.month >= 1 && b.month <= 12)
    .map((b) => ({ id: String(b.id), name: String(b.name), day: +b.day, month: +b.month, lunar: !!b.lunar }));
}

function save() {
  storage.set(CONFIG.storageKeys.birthdays, list);
  listeners.slice().forEach((fn) => fn(list));
}

export function getBirthdays() {
  return list;
}

export function onBirthdaysChange(fn) {
  listeners.push(fn);
}

/** Thêm mới (không có id) hoặc sửa (có id). */
export function saveBirthday(b) {
  const item = {
    id: b.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: String(b.name).trim().slice(0, 40),
    day: +b.day,
    month: +b.month,
    lunar: !!b.lunar,
  };
  const i = list.findIndex((x) => x.id === item.id);
  list = i >= 0 ? list.slice(0, i).concat([item], list.slice(i + 1)) : list.concat([item]);
  save();
  return item;
}

export function deleteBirthday(id) {
  list = list.filter((x) => x.id !== id);
  save();
}
