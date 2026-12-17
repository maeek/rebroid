#!/system/bin/sh
# Paste this whole block in the affected device's Rebroid container terminal.
# It reads package state and recent messages. Only allowlisted fields leave the shell.
(
  echo '--- FLOW check ---'
  printf 'Android SDK %s\n' "$(getprop ro.build.version.sdk | grep -E '^[0-9]+$')"
  user_id=$(am get-current-user 2>/dev/null | grep -E '^[0-9]+$')
  if [ -z "$user_id" ]; then
    echo 'Cannot read active Android user'
    exit 1
  fi
  for pkg in com.google.android.gms com.android.vending com.google.android.gsf com.apcoaflow.consumer; do
    path=$(pm path --user "$user_id" "$pkg" 2>/dev/null | head -n 1)
    case "$path" in
      package:/data/app/*) source=data ;;
      package:/system/*|package:/product/*|package:/system_ext/*) source=image ;;
      package:*) source=other ;;
      *) echo "$pkg unavailable for active user"; continue ;;
    esac
    state=unknown
    if pm list packages -e --user "$user_id" "$pkg" 2>/dev/null | grep -Fxq "package:$pkg"; then
      state=enabled
    elif pm list packages -d --user "$user_id" "$pkg" 2>/dev/null | grep -Fxq "package:$pkg"; then
      state=disabled
    fi
    # Ignore the hidden factory package when an update has replaced it.
    version=$(dumpsys package "$pkg" 2>/dev/null | grep -Eo 'versionName=[0-9]+(\.[0-9]+)*' | head -n 1)
    printf '%s %s %s %s\n' "$pkg" "$source" "$state" "${version:-version-unknown}"
  done
  if dumpsys package com.google.android.gsf 2>/dev/null | grep -Fq 'com.google.android.gsf.gservices'; then
    echo 'GSF lists legacy GServices'
  else
    echo 'Legacy GServices declaration not observed'
  fi
  echo 'Recent signals (may include earlier attempts)'
  logcat -d -t 3000 -v brief 2>/dev/null |
    grep -Ei 'com\.google\.android\.(gms|gsf)|GooglePlayServicesUtil|GoogleApiAvailability|Google Maps Android API|com\.apcoaflow\.consumer|DynamiteModule|GmsAuth' |
    grep -Eo 'INSTALL_(FAILED|PARSE_FAILED)_[A-Z_]+|Google Play services out of date|Requires [0-9]+ but found [0-9]+|SERVICE_(UPDATING|VERSION_UPDATE_REQUIRED|DISABLED|INVALID|MISSING)|Failed to find provider com\.google\.android\.gsf\.gservices|Failed to load remote module|Authorization failure|BadAuthentication|SIGN_IN_REQUIRED|NETWORK_ERROR|INVALID_ACCOUNT|FATAL EXCEPTION' |
    sort -u
  echo '--- end FLOW check ---'
)
