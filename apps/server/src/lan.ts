import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';

/** `http://<ip>:<port>` for every non-internal IPv4 address, so the user can type one into the phones. */
export function lanUrls(
  port: number,
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): string[] {
  const out: string[] = [];
  for (const list of Object.values(interfaces)) {
    for (const info of list ?? []) {
      // `family` is the string 'IPv4' on Node 18+; older versions used the number 4.
      const v4 = info.family === 'IPv4' || (info.family as unknown) === 4;
      if (v4 && !info.internal) out.push(`http://${info.address}:${port}`);
    }
  }
  return [...new Set(out)];
}
