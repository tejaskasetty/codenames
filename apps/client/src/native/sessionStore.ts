import * as SecureStore from 'expo-secure-store';
import type { StorageLike } from '../../../../packages/multiplayer/client';

/** Player bearer tokens remain in the phone's encrypted OS storage. */
export const nativeSessionStorage: StorageLike = {
  getItem: key => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  removeItem: key => SecureStore.deleteItemAsync(key),
};
