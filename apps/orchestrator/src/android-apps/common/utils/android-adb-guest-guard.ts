// Managed devices run adbd as root without authentication, so the device keeps its own apps away from it.
//
// Required on every device: drop TCP connections to the ADB port that arrive on the loopback interface.
// Anything inside the device that connects to one of its own addresses, including its container IP, is
// delivered through `lo`, while the display sidecar connects from outside through the container's own
// interface. This rule needs only the base iptables filter table, so it works on any Linux host.
//
// Extra on a privileged device, which reaches the host: apps (uid 10000 and above) also cannot open TCP
// connections to any local port, which still protects adbd if root moves its port at runtime. That rule
// needs the host's `xt_owner` and `xt_addrtype` modules. Without them the device keeps the required rule
// and the script sets `adb_guard_partial` so the orchestrator can warn administrators.
//
// Rules are idempotent and go first, ahead of the chains netd owns.
export const adbGuestGuardScript = (
  port: number,
  blockAppsFromDevice: boolean,
) => {
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('A valid TCP ADB port is required.');
  }
  return [
    'adb_guard_partial=',
    'adb_guard_rule() {',
    '  adb_guard_bin=$1 adb_guard_chain=$2',
    '  shift 2',
    '  "$adb_guard_bin" -w 2 -C "$adb_guard_chain" "$@" -j DROP 2>/dev/null ||',
    '    "$adb_guard_bin" -w 2 -I "$adb_guard_chain" 1 "$@" -j DROP',
    '}',
    'adb_guard_family() {',
    `  adb_guard_rule "$1" INPUT -i lo -p tcp --dport ${port} || return 1`,
    ...(blockAppsFromDevice
      ? [
          '  adb_guard_rule "$1" OUTPUT -p tcp -m owner --uid-owner 10000-2147483647 -m addrtype --dst-type LOCAL 2>/dev/null ||',
          '    adb_guard_partial=1',
        ]
      : []),
    '}',
    'adb_guard() {',
    '  adb_guard_partial=',
    '  adb_guard_family iptables || return 1',
    '  [ "$(cat /proc/sys/net/ipv6/conf/lo/disable_ipv6 2>/dev/null)" = 1 ] ||',
    '    adb_guard_family ip6tables',
    '}',
  ].join('\n');
};

export const adbGuestGuardUnavailable = 'ADB guard unavailable.';

/** Printed when a privileged device runs with only the required ADB port rule. */
export const adbGuestGuardPartial = 'ADB app rule unavailable.';

/** The device log entry an administrator sees on the Diagnostics tab. */
export const adbGuestGuardPartialLog =
  'Apps on this device are blocked from its ADB port, but not from its other local ports, because the host lacks the xt_owner and xt_addrtype kernel modules. Load them on the host and restart the device for full protection.';
