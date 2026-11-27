import { PermissionsAndroid, Platform } from 'react-native';
import { isLocalRoomServer } from '../../../../packages/platform/network';

export async function requireLocalNetworkAccess(server: string): Promise<void> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 37 || !isLocalRoomServer(server)) return;
  const permission = PermissionsAndroid.PERMISSIONS.ACCESS_LOCAL_NETWORK;
  if (await PermissionsAndroid.check(permission)) return;
  const result = await PermissionsAndroid.request(permission, {
    title: 'Join games on your Wi-Fi',
    message: 'Allow The Field Office to connect to the room server on your local network.',
    buttonPositive: 'Continue', buttonNegative: 'Cancel',
  });
  if (result !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Allow Nearby devices or Local network in this app’s phone settings to join a Wi-Fi game.');
}
