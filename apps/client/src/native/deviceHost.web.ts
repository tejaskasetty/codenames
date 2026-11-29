const idle = { active: false, url: '', warning: '' };
export const getDeviceHostSnapshot = () => idle;
export const subscribeDeviceHost = (_listener: () => void) => () => {};
export async function restoreDeviceHost() {}
export async function startDeviceHost(): Promise<string> { throw new Error('The web app uses its current game host.'); }
