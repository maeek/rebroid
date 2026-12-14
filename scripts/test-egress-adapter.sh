#!/usr/bin/env bash
# Runs the egress adapter script against fake iptables, ip and curl commands on
# PATH and checks the host commands it sends and the status it reports. Needs no
# container engine; the real routing is covered by the manual checklist in
# apps/egress-adapter/README.md.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
adapter="${repo_root}/apps/egress-adapter/egress-adapter"
shell="${EGRESS_ADAPTER_SHELL:-sh}"
temporary="$(mktemp -d)"
trap 'chmod -R u+w "${temporary}"; rm -rf "${temporary}"' EXIT

fake="${temporary}/fake"
bin="${temporary}/bin"
mkdir -p "${fake}" "${bin}"

# A small iptables model: one file per chain holding its rule specs, and a
# policy file per built-in chain. `iptables-<backend>` answers -S and -C,
# `iptables-<backend>-save` dumps every table and `iptables-<backend>-restore`
# applies a --noflush payload atomically and keeps a copy of it.
cat >"${bin}/fake-iptables" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
name="$(basename "$0")"
backend="${name#iptables-}"
mode=command
case "${backend}" in
  *-save) backend="${backend%-save}"; mode=save ;;
  *-restore) backend="${backend%-restore}"; mode=restore ;;
esac
state="${FAKE_DIR}/iptables/${backend}"
printf '%s %s\n' "${name}" "$*" >>"${FAKE_DIR}/calls.log"

chain_exists() { [[ -f "$1/$2/$3" ]]; }

if [[ "${mode}" == save ]]; then
  [[ -d "${state}" ]] || exit 0
  for table_dir in "${state}"/*; do
    table="$(basename "${table_dir}")"
    printf '*%s\n' "${table}"
    for chain_file in "${table_dir}"/*; do
      chain="$(basename "${chain_file}")"
      policy="-"
      [[ -f "${table_dir}/.policy-${chain}" ]] && policy="$(cat "${table_dir}/.policy-${chain}")"
      printf ':%s %s [0:0]\n' "${chain}" "${policy}"
    done
    for chain_file in "${table_dir}"/*; do
      chain="$(basename "${chain_file}")"
      while IFS= read -r rule; do printf -- '-A %s %s\n' "${chain}" "${rule}"; done <"${chain_file}"
    done
    printf 'COMMIT\n'
  done
  exit 0
fi

if [[ "${mode}" == restore ]]; then
  payload="$(cat)"
  printf '%s\n' "${payload}" >>"${FAKE_DIR}/restore-${backend}.log"
  if [[ -f "${FAKE_DIR}/restore-fails" ]]; then
    echo "iptables-restore: line 2 failed" >&2
    exit 1
  fi
  work="$(mktemp -d)"
  cp -R "${state}/." "${work}/"
  table=""
  while IFS= read -r line; do
    case "${line}" in
      '*'*) table="${line#\*}"; mkdir -p "${work}/${table}" ;;
      COMMIT) ;;
      :*)
        chain="${line#:}"; chain="${chain%% *}"
        : >"${work}/${table}/${chain}"
        ;;
      '-A '*)
        rest="${line#-A }"; chain="${rest%% *}"
        chain_exists "${work}" "${table}" "${chain}" || { echo "no chain ${chain}" >&2; exit 1; }
        printf '%s\n' "${rest#* }" >>"${work}/${table}/${chain}"
        ;;
      '-I '*)
        rest="${line#-I }"; chain="${rest%% *}"; rest="${rest#* }"
        [[ "${rest%% *}" == 1 ]] || { echo "only -I <chain> 1 is modelled" >&2; exit 1; }
        { printf '%s\n' "${rest#* }"; cat "${work}/${table}/${chain}"; } >"${work}/${table}/${chain}.new"
        mv "${work}/${table}/${chain}.new" "${work}/${table}/${chain}"
        ;;
      '-D '*)
        rest="${line#-D }"; chain="${rest%% *}"; rule="${rest#* }"
        file="${work}/${table}/${chain}"
        grep -qxF -- "${rule}" "${file}" || { echo "-D: no such rule" >&2; exit 1; }
        awk -v rule="${rule}" '!done && $0 == rule { done = 1; next } { print }' "${file}" >"${file}.new"
        mv "${file}.new" "${file}"
        ;;
      *) echo "unexpected restore line: ${line}" >&2; exit 1 ;;
    esac
  done <<<"${payload}"
  rm -rf "${state}"
  mv "${work}" "${state}"
  exit 0
fi

table=filter
action=""
chain=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -w) shift ;;
    -t) table="$2"; shift 2 ;;
    -S | -C) action="$1"; chain="$2"; shift 2; break ;;
    *) echo "unexpected argument $1" >&2; exit 2 ;;
  esac
done
file="${state}/${table}/${chain}"
if [[ ! -f "${file}" ]]; then
  echo "iptables: No chain/target/match by that name." >&2
  exit 1
fi
case "${action}" in
  -S)
    if [[ -f "${state}/${table}/.policy-${chain}" ]]; then
      printf -- '-P %s %s\n' "${chain}" "$(cat "${state}/${table}/.policy-${chain}")"
    else
      printf -- '-N %s\n' "${chain}"
    fi
    while IFS= read -r rule; do printf -- '-A %s %s\n' "${chain}" "${rule}"; done <"${file}"
    ;;
  -C) grep -qxF -- "$*" "${file}" ;;
  *) echo "unexpected action" >&2; exit 2 ;;
esac
FAKE
chmod +x "${bin}/fake-iptables"
for backend in nft legacy; do
  for suffix in "" -save -restore; do
    ln -s fake-iptables "${bin}/iptables-${backend}${suffix}"
  done
done

# `ip`: the policy rules live in a file; `route get` answers from route-output
# for forwarded traffic and from reply-route-output for replies to the egress
# network.
cat >"${bin}/ip" <<'FAKE'
#!/usr/bin/env bash
printf 'ip %s\n' "$*" >>"${FAKE_DIR}/calls.log"
case "$*" in
  "-4 rule show")
    cat "${FAKE_DIR}/ip-rules"
    ;;
  "rule add "*)
    [[ ! -f "${FAKE_DIR}/rule-add-fails" ]] || { echo "RTNETLINK answers: Operation not permitted" >&2; exit 2; }
    set -- "${@:3}"
    to="" table="" priority=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        to) to="$2" ;;
        lookup) table="$2" ;;
        priority) priority="$2" ;;
        *) echo "unexpected rule argument $1" >&2; exit 2 ;;
      esac
      shift 2
    done
    printf '%s:\tfrom all to %s lookup %s\n' "${priority}" "${to}" "${table}" >>"${FAKE_DIR}/ip-rules"
    ;;
  "route get 1.1.1.1 "*)
    cat "${FAKE_DIR}/route-output"
    exit "$(cat "${FAKE_DIR}/route-status")"
    ;;
  "route get "*)
    cat "${FAKE_DIR}/reply-route-output"
    ;;
  # The main table: one route spec per line in main-routes.
  "-4 -j route show table main")
    printf '['
    sep=''
    while IFS= read -r line; do
      [[ -n "${line}" ]] || continue
      printf '%s{"dst":"%s","spec":"%s"}' "${sep}" "${line%% *}" "${line}"
      sep=','
    done <"${FAKE_DIR}/main-routes"
    printf ']\n'
    ;;
  # Like the kernel, refuses a route whose destination is taken (metrics aside).
  "-4 route add "*)
    spec="${*:4}"
    spec="${spec% table main}"
    [[ ! -f "${FAKE_DIR}/route-add-fails" ]] || { echo "RTNETLINK answers: Invalid argument" >&2; exit 2; }
    dst="${spec#blackhole }"
    dst="${dst%% *}"
    ! grep -q "^\(blackhole \)\?${dst} " "${FAKE_DIR}/main-routes" || { echo "RTNETLINK answers: File exists" >&2; exit 2; }
    printf '%s\n' "${spec}" >>"${FAKE_DIR}/main-routes"
    ;;
  "-4 route del "*)
    spec="${*:4}"
    spec="${spec% table main}"
    grep -qxF "${spec}" "${FAKE_DIR}/main-routes" || { echo "RTNETLINK answers: No such process" >&2; exit 2; }
    grep -vxF "${spec}" "${FAKE_DIR}/main-routes" >"${FAKE_DIR}/main-routes.new" || true
    mv "${FAKE_DIR}/main-routes.new" "${FAKE_DIR}/main-routes"
    ;;
  "-4 route show table main exact "*)
    grep "^$6 " "${FAKE_DIR}/main-routes" || true
    ;;
  "-4 route flush table main proto "*)
    grep -v " proto $7\( \|$\)" "${FAKE_DIR}/main-routes" >"${FAKE_DIR}/main-routes.new" || true
    mv "${FAKE_DIR}/main-routes.new" "${FAKE_DIR}/main-routes"
    ;;
  *)
    echo "unexpected ip command: $*" >&2
    exit 2
    ;;
esac
FAKE
cat >"${bin}/curl" <<'FAKE'
#!/usr/bin/env bash
printf 'curl %s\n' "$*" >>"${FAKE_DIR}/calls.log"
cat "${FAKE_DIR}/curl-body"
exit "$(cat "${FAKE_DIR}/curl-status")"
FAKE
chmod +x "${bin}/ip" "${bin}/curl"

failures=0
fail() {
  echo "not ok - ${current}: $*" >&2
  failures=$((failures + 1))
}
expect_equal() {
  if [[ "$1" != "$2" ]]; then
    fail "$3"$'\n'"--- expected"$'\n'"$2"$'\n'"--- actual"$'\n'"$1"
  fi
}
expect_contains() {
  if [[ "$1" != *"$2"* ]]; then
    fail "$3: expected to contain '$2' in"$'\n'"$1"
  fi
}

sys="${temporary}/sys/class/net"
run_dir="${temporary}/run"
forward_file="${temporary}/ip_forward"

add_interface() {
  mkdir -p "${sys}/$1"
  printf '%s\n' "$2" >"${sys}/$1/address"
}

# A gluetun-like namespace: eth0 on the platform network, eth1 on the egress
# network, eth2 on a second Docker network, wg0 the tunnel and lo. The VPN
# blocks forwarding by default.
reset_host() {
  chmod -R u+w "${temporary}"
  rm -rf "${fake:?}"/* "${temporary}/sys" "${run_dir}"
  mkdir -p "${fake}/iptables/nft/filter" "${fake}/iptables/nft/nat" "${fake}/iptables/nft/mangle" "${run_dir}"
  add_interface lo 00:00:00:00:00:00
  add_interface eth0 02:42:ac:11:00:02
  add_interface eth1 02:42:ac:1e:00:02
  add_interface eth2 02:42:ac:12:00:03
  mkdir -p "${sys}/wg0" && : >"${sys}/wg0/address"
  echo 1420 >"${sys}/wg0/mtu"
  local filter="${fake}/iptables/nft/filter" nat="${fake}/iptables/nft/nat" mangle="${fake}/iptables/nft/mangle"
  for chain in INPUT FORWARD OUTPUT; do : >"${filter}/${chain}"; done
  echo DROP >"${filter}/.policy-INPUT"
  echo DROP >"${filter}/.policy-FORWARD"
  echo DROP >"${filter}/.policy-OUTPUT"
  printf '%s\n' '-o wg0 -j ACCEPT' >"${filter}/OUTPUT"
  for chain in PREROUTING INPUT OUTPUT POSTROUTING; do
    : >"${nat}/${chain}"
    echo ACCEPT >"${nat}/.policy-${chain}"
  done
  for chain in PREROUTING INPUT FORWARD OUTPUT POSTROUTING; do
    : >"${mangle}/${chain}"
    echo ACCEPT >"${mangle}/.policy-${chain}"
  done
  # wg-quick style: everything without the tunnel's mark goes to its table.
  printf '0:\tfrom all lookup local\n32765:\tnot from all fwmark 0xca6c lookup 51820\n32766:\tfrom all lookup main\n' >"${fake}/ip-rules"
  printf '1\n' >"${forward_file}"
  printf '1.1.1.1 from 172.30.0.1 via 10.64.0.1 dev wg0 table 51820\n    cache iif eth1\n' >"${fake}/route-output"
  echo 0 >"${fake}/route-status"
  printf '172.30.0.1 from 1.1.1.1 dev eth1\n    cache iif wg0\n' >"${fake}/reply-route-output"
  echo '{"ip":"203.0.113.7","city":"Amsterdam","country":"NL"}' >"${fake}/curl-body"
  echo 0 >"${fake}/curl-status"
}

adapter() {
  env \
    PATH="${bin}:${PATH}" \
    FAKE_DIR="${fake}" \
    EGRESS_MAC=02:42:AC:1E:00:02 \
    EGRESS_SUBNET=172.30.0.0/24 \
    EGRESS_HOST_IP=172.30.0.1 \
    DOCKER_MACS=02:42:ac:11:00:02,02:42:ac:1e:00:02,02:42:ac:12:00:03 \
    EGRESS_SYS_CLASS_NET="${sys}" \
    EGRESS_IP_FORWARD_FILE="${forward_file}" \
    EGRESS_RUN_DIR="${run_dir}" \
    "$@"
}
run_adapter() {
  set +e
  output="$(adapter "${shell}" "${adapter}" "$@" 2>"${temporary}/stderr")"
  status=$?
  set -e
  errors="$(cat "${temporary}/stderr")"
}
restores() { cat "${fake}/restore-$1.log" 2>/dev/null || true; }
status_without_time() {
  sed -E 's/,"checkedAt":"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z"//' "${run_dir}/status.json"
}

install_payload='*filter
:REBROID_EGRESS - [0:0]
:REBROID_EGRESS_OUT - [0:0]
-I FORWARD 1 -j REBROID_EGRESS
-A REBROID_EGRESS -i eth1 -o eth0 -j DROP
-A REBROID_EGRESS -i eth1 -o eth1 -j DROP
-A REBROID_EGRESS -i eth1 -o eth2 -j DROP
-A REBROID_EGRESS -i eth1 -j ACCEPT
-A REBROID_EGRESS -o eth1 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT
-I OUTPUT 1 -j REBROID_EGRESS_OUT
-A REBROID_EGRESS_OUT -o eth1 -p icmp -m conntrack --ctstate RELATED -j ACCEPT
COMMIT
*nat
:REBROID_EGRESS_NAT - [0:0]
-I POSTROUTING 1 -j REBROID_EGRESS_NAT
-A REBROID_EGRESS_NAT -o eth0 -j RETURN
-A REBROID_EGRESS_NAT -o eth1 -j RETURN
-A REBROID_EGRESS_NAT -o eth2 -j RETURN
-A REBROID_EGRESS_NAT -s 172.30.0.0/24 -j MASQUERADE
COMMIT
*mangle
:REBROID_EGRESS_MSS - [0:0]
-I FORWARD 1 -j REBROID_EGRESS_MSS
-A REBROID_EGRESS_MSS -i eth1 -p tcp -m tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu
-A REBROID_EGRESS_MSS -o eth1 -p tcp -m tcp --tcp-flags SYN,RST SYN -j TCPMSS --set-mss 1380
COMMIT'
reply_rule='100:	from all to 172.30.0.0/24 lookup main'
healthy='{"rules":true,"route":"tunnel","replyRoute":true,"forwarding":true}'

current="installs the forward and NAT chains from the MACs"
reset_host
run_adapter reconcile
expect_equal "${status}" 0 "exit status"
expect_equal "$(restores nft)" "${install_payload}" "restore payload"
expect_equal "$(restores legacy)" "" "legacy backend untouched"
expect_equal "$(status_without_time)" "${healthy}" "status file"
grep -qE '"checkedAt":"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z"' "${run_dir}/status.json" ||
  fail "status file has no checkedAt"
expect_contains "$(cat "${fake}/calls.log")" "ip route get 1.1.1.1 from 172.30.0.1 iif eth1" "route check"
expect_contains "$(cat "${fake}/calls.log")" "ip route get 172.30.0.1 from 1.1.1.1 iif wg0" "reply route check"
expect_equal "$(grep -c "^${reply_rule}$" "${fake}/ip-rules")" 1 "reply rule added"
run_adapter health
expect_equal "${status}" 0 "health passes"
expect_contains "${output}" "${healthy%\}}" "health prints the status"
expect_contains "$(cat "${fake}/calls.log")" "iptables-nft-restore -w --noflush" "restore keeps other rules"

current="leaves rules that are in place alone"
: >"${fake}/restore-nft.log"
: >"${fake}/calls.log"
run_adapter reconcile
expect_equal "${status}" 0 "exit status"
expect_equal "$(restores nft)" "" "no restore"
if grep -q '^ip rule add' "${fake}/calls.log"; then fail "added the reply rule again"; fi

current="restores the rules after the VPN flushes its firewall"
reset_host
run_adapter reconcile
: >"${fake}/restore-nft.log"
for table in filter nat mangle; do
  rm -f "${fake}/iptables/nft/${table}/REBROID_EGRESS"*
  sed -i.bak '/REBROID_EGRESS/d' "${fake}/iptables/nft/${table}"/[A-Z]*
done
run_adapter reconcile
expect_equal "${status}" 0 "exit status"
expect_equal "$(restores nft)" "${install_payload}" "restore payload"

current="moves the jump back to the top when the VPN inserts rules ahead of it"
reset_host
run_adapter reconcile
: >"${fake}/restore-nft.log"
forward="${fake}/iptables/nft/filter/FORWARD"
{ echo '-i wg0 -j ACCEPT'; cat "${forward}"; echo '-j REBROID_EGRESS'; } >"${forward}.new"
mv "${forward}.new" "${forward}"
run_adapter reconcile
expect_equal "${status}" 0 "exit status"
expect_equal "$(restores nft | sed -n '1,6p')" '*filter
:REBROID_EGRESS - [0:0]
:REBROID_EGRESS_OUT - [0:0]
-D FORWARD -j REBROID_EGRESS
-D FORWARD -j REBROID_EGRESS
-I FORWARD 1 -j REBROID_EGRESS' "filter payload"
expect_equal "$(cat "${forward}")" '-j REBROID_EGRESS
-i wg0 -j ACCEPT' "forward chain"
expect_contains "$(restores nft)" ':REBROID_EGRESS_NAT - [0:0]
-D POSTROUTING -j REBROID_EGRESS_NAT
-I POSTROUTING 1 -j REBROID_EGRESS_NAT' "NAT chain rebuilt in the same restore"

reset_host
run_adapter reconcile
: >"${fake}/restore-nft.log"
postrouting="${fake}/iptables/nft/nat/POSTROUTING"
{ echo '-o wg0 -j MASQUERADE'; cat "${postrouting}"; } >"${postrouting}.new"
mv "${postrouting}.new" "${postrouting}"
run_adapter reconcile
expect_contains "$(restores nft)" '-D POSTROUTING -j REBROID_EGRESS_NAT
-I POSTROUTING 1 -j REBROID_EGRESS_NAT' "NAT jump moved"
expect_equal "$(cat "${postrouting}")" '-j REBROID_EGRESS_NAT
-o wg0 -j MASQUERADE' "POSTROUTING chain"

current="rebuilds a chain whose rules changed"
reset_host
run_adapter reconcile
: >"${fake}/restore-nft.log"
sed -i.bak '/-o eth0 -j DROP/d' "${fake}/iptables/nft/filter/REBROID_EGRESS"
run_adapter reconcile
expect_equal "$(restores nft | sed -n '1,4p')" '*filter
:REBROID_EGRESS - [0:0]
:REBROID_EGRESS_OUT - [0:0]
-D FORWARD -j REBROID_EGRESS' "filter payload"
expect_equal "$(sed -n 1p "${fake}/iptables/nft/filter/REBROID_EGRESS")" "-i eth1 -o eth0 -j DROP" "drop rule back"
echo '-j ACCEPT' >>"${fake}/iptables/nft/nat/REBROID_EGRESS_NAT"
: >"${fake}/restore-nft.log"
run_adapter reconcile
expect_contains "$(restores nft)" ":REBROID_EGRESS_NAT - [0:0]" "extra NAT rule removed"
expect_equal "$(cat "${fake}/iptables/nft/nat/REBROID_EGRESS_NAT")" '-o eth0 -j RETURN
-o eth1 -j RETURN
-o eth2 -j RETURN
-s 172.30.0.0/24 -j MASQUERADE' "NAT chain"

current="uses the backend that holds the VPN's firewall"
reset_host
mv "${fake}/iptables/nft" "${fake}/iptables/legacy"
# Only the VPN's drop policies mark the backend in use.
: >"${fake}/iptables/legacy/filter/OUTPUT"
run_adapter reconcile
expect_equal "${status}" 0 "exit status"
expect_equal "$(restores legacy)" "${install_payload}" "legacy restore payload"
expect_equal "$(restores nft)" "" "nft untouched"

current="reports the route as docker when forwarded traffic leaves through a Docker interface"
reset_host
printf '1.1.1.1 from 172.30.0.1 via 172.17.0.1 dev eth0\n    cache iif eth1\n' >"${fake}/route-output"
run_adapter reconcile
expect_equal "${status}" 1 "exit status"
expect_equal "$(status_without_time)" '{"rules":true,"route":"docker","replyRoute":false,"forwarding":true}' "status file"
run_adapter health
expect_equal "${status}" 1 "health fails"

current="reports no route when forwarded traffic is unreachable"
reset_host
echo 'RTNETLINK answers: Network is unreachable' >"${fake}/route-output"
echo 2 >"${fake}/route-status"
run_adapter reconcile
expect_equal "$(status_without_time)" '{"rules":true,"route":"none","replyRoute":false,"forwarding":true}' "status after an error"
run_adapter health
expect_equal "${status}" 1 "health fails"
printf 'unreachable 1.1.1.1 from 172.30.0.1 dev wg0 table 51820\n' >"${fake}/route-output"
echo 0 >"${fake}/route-status"
run_adapter reconcile
expect_equal "$(status_without_time)" '{"rules":true,"route":"none","replyRoute":false,"forwarding":true}' "status for an unreachable route"

current="clamps the MSS to the tunnel MTU and follows its changes"
reset_host
run_adapter reconcile
echo 1280 >"${sys}/wg0/mtu"
: >"${fake}/restore-nft.log"
run_adapter reconcile
expect_equal "${status}" 0 "exit status"
expect_contains "$(restores nft)" "-A REBROID_EGRESS_MSS -o eth1 -p tcp -m tcp --tcp-flags SYN,RST SYN -j TCPMSS --set-mss 1240" "new MSS"
expect_equal "$(cat "${fake}/iptables/nft/mangle/FORWARD")" "-j REBROID_EGRESS_MSS" "one jump"
reset_host
printf '1.1.1.1 from 172.30.0.1 via 172.17.0.1 dev eth0\n' >"${fake}/route-output"
run_adapter reconcile
expect_equal "$(cat "${fake}/iptables/nft/mangle/REBROID_EGRESS_MSS")" "-i eth1 -p tcp -m tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu" "only the SYN clamp without a tunnel"

current="reports replies to the egress network routed into the tunnel"
reset_host
printf '172.30.0.1 from 1.1.1.1 dev wg0 table 51820\n    cache iif wg0\n' >"${fake}/reply-route-output"
run_adapter reconcile
expect_equal "${status}" 1 "exit status"
expect_equal "$(status_without_time)" '{"rules":true,"route":"tunnel","replyRoute":false,"forwarding":true}' "status file"
run_adapter health
expect_equal "${status}" 1 "health fails"

current="restores the reply rule after the VPN removes it"
reset_host
run_adapter reconcile
sed -i.bak '/^100:/d' "${fake}/ip-rules"
: >"${fake}/restore-nft.log"
run_adapter reconcile
expect_equal "${status}" 0 "exit status"
expect_equal "$(grep -c "^${reply_rule}$" "${fake}/ip-rules")" 1 "reply rule back"
expect_equal "$(restores nft)" "" "iptables rules untouched"
sed -i.bak '/^100:/d' "${fake}/ip-rules"
touch "${fake}/rule-add-fails"
run_adapter reconcile
expect_equal "${status}" 1 "exit status when the rule can't be added"
expect_equal "$(status_without_time)" '{"rules":false,"route":"tunnel","replyRoute":true,"forwarding":true}' "status file"

current="turns forwarding on, and reports it when it stays off"
reset_host
echo 0 >"${forward_file}"
run_adapter reconcile
expect_equal "${status}" 0 "exit status"
expect_equal "$(cat "${forward_file}")" 1 "forwarding turned on"
# Docker mounts /proc/sys read-only. Root ignores file modes, so that case
# only runs as another user.
if [[ "$(id -u)" -ne 0 ]]; then
  echo 0 >"${forward_file}"
  chmod a-w "${forward_file}"
  run_adapter reconcile
  expect_equal "${status}" 1 "exit status"
  expect_equal "$(status_without_time)" '{"rules":true,"route":"tunnel","replyRoute":true,"forwarding":false}' "status file"
  run_adapter health
  expect_equal "${status}" 1 "health fails"
fi

current="installs nothing when the egress interface is missing"
reset_host
rm -rf "${sys}/eth1"
run_adapter reconcile
expect_equal "${status}" 1 "exit status"
expect_equal "$(restores nft)" "" "no restore"
expect_equal "$(status_without_time)" '{"rules":false,"route":"none","replyRoute":false,"forwarding":true}' "status file"
reset_host
add_interface eth1.10 02:42:ac:1e:00:02
run_adapter reconcile
expect_equal "${status}" 1 "two interfaces with the egress MAC"
expect_equal "$(restores nft)" "" "no restore for an ambiguous egress MAC"

current="reports missing rules when the restore fails"
reset_host
touch "${fake}/restore-fails"
run_adapter reconcile
expect_equal "${status}" 1 "exit status"
expect_equal "$(status_without_time)" '{"rules":false,"route":"tunnel","replyRoute":true,"forwarding":true}' "status file"
run_adapter health
expect_equal "${status}" 1 "health fails"

current="fails health on a stale status"
reset_host
run_adapter reconcile
touch -t 202001010000 "${run_dir}/status.json"
run_adapter health
expect_equal "${status}" 1 "health fails"
rm -f "${run_dir}/status.json"
run_adapter health
expect_equal "${status}" 1 "health fails without a status"

current="refuses invalid settings"
reset_host
set +e
output="$(adapter EGRESS_MAC=not-a-mac "${shell}" "${adapter}" reconcile 2>&1)"
status=$?
set -e
expect_equal "${status}" 2 "exit status"
expect_contains "${output}" "EGRESS_MAC" "message"
expect_contains "${output}" '{"level":50,"time":' "logged as an error"
expect_contains "${output}" '"service":"egress-adapter","msg":"EGRESS_MAC must be a MAC address"}' "logged as JSON"
set +e
output="$(adapter EGRESS_SUBNET=172.30.0.9/24 DOCKER_MACS= "${shell}" "${adapter}" reconcile 2>&1)"
status=$?
set -e
expect_equal "${status}" 0 "a subnet given by any address is accepted"
expect_contains "$(restores nft)" "-A REBROID_EGRESS_NAT -s 172.30.0.0/24 -j MASQUERADE" "subnet normalized"
expect_contains "$(restores nft)" "-A REBROID_EGRESS -i eth1 -o eth1 -j DROP" "egress MAC always counts as Docker"

current="prints the exit IP and country"
reset_host
run_adapter exit-ip
expect_equal "${status}" 0 "exit status"
expect_equal "${output}" '{"ip":"203.0.113.7","country":"NL"}' "output"
expect_contains "$(cat "${fake}/calls.log")" "https://ipinfo.io/json" "default URL"
run_adapter exit-ip https://ifconfig.example/json
expect_contains "$(cat "${fake}/calls.log")" "https://ifconfig.example/json" "given URL"
echo '203.0.113.8' >"${fake}/curl-body"
run_adapter exit-ip https://ip.example/
expect_equal "${output}" '{"ip":"203.0.113.8","country":null}' "plain text answer"
echo '{"ip":"2001:db8::1"}' >"${fake}/curl-body"
run_adapter exit-ip
expect_equal "${output}" '{"ip":"2001:db8::1","country":null}' "no country"
echo '<html>blocked</html>' >"${fake}/curl-body"
run_adapter exit-ip
expect_equal "${status}" 1 "no address"
echo 22 >"${fake}/curl-status"
run_adapter exit-ip
expect_equal "${status}" 1 "fetch failure"
run_adapter exit-ip file:///etc/passwd
expect_equal "${status}" 2 "only http and https URLs"

current="refuses an exit IP test when forwarded traffic would not use the tunnel"
reset_host
printf '1.1.1.1 from 172.30.0.1 via 172.17.0.1 dev eth0\n' >"${fake}/route-output"
run_adapter exit-ip
expect_equal "${status}" 1 "exit status"
expect_contains "${errors}" "route: docker" "message"
if grep -q '^curl' "${fake}/calls.log"; then fail "fetched through a Docker interface"; fi

current="escapes log messages as JSON"
reset_host
ROUTE_ADD='bad "route" \\ spec' run_adapter route-apply
expect_equal "${status}" 2 "exit status"
node -e 'const entry = JSON.parse(process.argv[1]); if (entry.msg !== "invalid route spec: bad \"route\" \\\\ spec" || entry.level !== 50) process.exit(1)' "${errors}" ||
  fail "log line is not JSON with the message: ${errors}"

current="splits the tunnel's covering route for a moment and puts it back"
reset_host
printf '%s\n' '0.0.0.0/1 via 10.7.7.1 dev tun0' '128.0.0.0/1 via 10.7.7.1 dev tun0' >"${fake}/main-routes"
run_adapter routes
expect_equal "${status}" 0 "routes status"
expect_contains "${output}" '"dst":"128.0.0.0/1"' "routes output"
ROUTE_ADD=$'192.0.0.0/2 via 10.7.7.1 dev tun0 proto 211\n128.0.0.0/3 via 10.7.7.1 dev tun0 proto 211' \
  ROUTE_DELETE='128.0.0.0/1 via 10.7.7.1 dev tun0' run_adapter route-apply
expect_equal "${status}" 0 "split status"
expect_equal "$(cat "${fake}/main-routes")" $'0.0.0.0/1 via 10.7.7.1 dev tun0\n192.0.0.0/2 via 10.7.7.1 dev tun0 proto 211\n128.0.0.0/3 via 10.7.7.1 dev tun0 proto 211' "split routes"
adds_before_delete="$(grep -n 'route \(add\|del\)' "${fake}/calls.log" | cut -d: -f2 | cut -d' ' -f4)"
expect_equal "${adds_before_delete}" $'add\nadd\ndel' "adds before the delete"
ROUTE_ADD='128.0.0.0/1 via 10.7.7.1 dev tun0' ROUTE_FLUSH_PROTO=211 run_adapter route-apply
expect_equal "${status}" 0 "restore status"
expect_equal "$(cat "${fake}/main-routes")" $'0.0.0.0/1 via 10.7.7.1 dev tun0\n128.0.0.0/1 via 10.7.7.1 dev tun0' "restored table"
# Deleting a route that is gone already is fine.
ROUTE_DELETE='172.0.0.0/12 via 10.7.7.1 dev tun0 proto 211' run_adapter route-apply
expect_equal "${status}" 0 "repeated delete"

current="never replaces a route that is already there"
reset_host
printf '%s\n' '128.0.0.0/1 via 10.7.7.1 dev tun0' '172.18.0.0/16 dev eth0 proto kernel scope link' >"${fake}/main-routes"
ROUTE_ADD='172.18.0.0/16 via 10.7.7.1 dev tun0 proto 211' ROUTE_DELETE='128.0.0.0/1 via 10.7.7.1 dev tun0' run_adapter route-apply
expect_equal "${status}" 2 "exit status"
expect_equal "$(cat "${fake}/main-routes")" $'128.0.0.0/1 via 10.7.7.1 dev tun0\n172.18.0.0/16 dev eth0 proto kernel scope link' "routes unchanged"

current="keeps a route's type and onlink flag"
reset_host
printf '%s\n' 'blackhole 128.0.0.0/1 metric 5' '0.0.0.0/1 via 10.7.7.1 dev tun0 onlink' >"${fake}/main-routes"
ROUTE_ADD='blackhole 192.0.0.0/2 proto 211 metric 5' ROUTE_DELETE='blackhole 128.0.0.0/1 metric 5' run_adapter route-apply
expect_equal "${status}" 0 "split status"
expect_equal "$(cat "${fake}/main-routes")" $'0.0.0.0/1 via 10.7.7.1 dev tun0 onlink\nblackhole 192.0.0.0/2 proto 211 metric 5' "typed routes"
ROUTE_DELETE='0.0.0.0/1 via 10.7.7.1 dev tun0 onlink' run_adapter route-apply
expect_equal "${status}" 0 "onlink delete status"

current="refuses route specs that are not plain routes"
reset_host
: >"${fake}/main-routes"
for bad in '128.0.0.0/1 via 10.7.7.1 dev tun0; reboot' '128.0.0.0/1 table local' '128.0.0.0/1 dev' 'x via 1.2.3.4' '128.0.0.0/1 dev -tun0' 'local 128.0.0.0/1' 'blackhole' '128.0.0.0/1 mtu 1400' '128.0.0.0/1 nexthop via 10.7.7.1'; do
  ROUTE_ADD="${bad}" run_adapter route-apply
  expect_equal "${status}" 2 "refuses ${bad}"
done
if grep -qs 'route add' "${fake}/calls.log"; then fail "ran ip for an invalid spec"; fi
ROUTE_FLUSH_PROTO='211; reboot' run_adapter route-apply
expect_equal "${status}" 2 "refuses a bad protocol"

current="stops when a split route cannot be added, before deleting anything"
reset_host
printf '%s\n' '128.0.0.0/1 via 10.7.7.1 dev tun0' >"${fake}/main-routes"
touch "${fake}/route-add-fails"
ROUTE_ADD='192.0.0.0/2 via 10.7.7.1 dev tun0 proto 211' ROUTE_DELETE='128.0.0.0/1 via 10.7.7.1 dev tun0' run_adapter route-apply
expect_equal "${status}" 2 "exit status"
expect_equal "$(cat "${fake}/main-routes")" '128.0.0.0/1 via 10.7.7.1 dev tun0' "covering route kept"

if [[ "${failures}" -gt 0 ]]; then
  echo "${failures} egress adapter check(s) failed" >&2
  exit 1
fi
echo "Egress adapter checks passed"
